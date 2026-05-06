import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

const WORKSPACE_DIR = "/workspace";
const AGENT_DIR = "/home/agent/.pi/agent";
const USER_SKILLS_DIR = `${AGENT_DIR}/skills`;
const SHARED_SKILLS_RUNTIME_DIR = `${AGENT_DIR}/shared-skills`;
const SHARED_SKILLS_CONTAINER_DIR = "/opt/benchos/shared-skills";
const WORKSPACE_SKILLS_DIR = `${WORKSPACE_DIR}/skills`;
const SESSION_DIR = (process.env.BENCHOS_AGENT_SESSION_DIR ?? `${AGENT_DIR}/sessions`).trim();
const GENERATED_SESSION_CONTEXT_FILE = `${AGENT_DIR}/session-context.md`;
const SESSION_BOOTSTRAP_STATE_PATH = (
  process.env.BENCHOS_AGENT_SESSION_BOOTSTRAP_STATE_PATH ?? `${AGENT_DIR}/session-bootstrap-state.json`
).trim();
const SESSION_BOOTSTRAP_FILES = [
  { relativePath: "AGENTS.md", required: true },
  { relativePath: "IDENTITY.md", required: true },
  { relativePath: "SOUL.md", required: true },
  { relativePath: "TOOLS.md", required: false },
  { relativePath: "USER.md", required: true },
  { relativePath: "LAB.md", required: true },
  { relativePath: "BOOTSTRAP.md", required: false }
];
const CLI_PATH = (process.env.BENCHOS_AGENT_CLI_PATH ?? "/usr/local/bin/benchos-cli").trim();
const PROVIDER = (process.env.BENCHOS_AGENT_PROVIDER ?? "openai").trim();
const MODEL_TIER = (process.env.BENCHOS_AGENT_MODEL_TIER ?? "standard").trim();
const MODEL_NAME = (
  process.env.BENCHOS_AGENT_MODEL ??
  process.env.OPENAI_MODEL ??
  "gpt-5.4"
).trim();
const VALID_THINKING_LEVELS = new Set(["off", "minimal", "low", "medium", "high", "xhigh"]);
const THINKING_LEVEL = normalizeThinkingLevel(process.env.BENCHOS_AGENT_THINKING, "high");
const CLI_POLICY_PROMPT = [
  "Policy constraints:",
  "1. To interact with LabBook features, ONLY call the `labbook_cli` tool.",
  "2. Do not use direct network/API calls for LabBook features.",
  "3. You may use filesystem tools only inside /workspace, except when reading canonical skill files under /home/agent/.pi/agent/skills or /home/agent/.pi/agent/shared-skills.",
  "4. If labbook_cli fails because it is not installed yet, explain what command would have been run.",
  "5. For Lab Calendar creation/update, use `/api/calendar/experiments` (or `/api/lab-calendar/experiments` alias).",
  "6. For Equipment Calendar booking creation/update, use `/api/equipment-calendar/bookings` (or `/api/bookings` alias).",
  "7. Do NOT use `/api/entries` as the primary write path for calendar or equipment bookings.",
  "8. Uploading a file to `/workspace` or `.chat-context` does not attach it to LabBook records.",
  "9. For Registry plasmid maps, upload the file to `/api/registry/:id/attachments` and verify via `GET /api/registry/:id/attachments` before claiming success.",
  "10. For local workspace files, prefer the filesystem `read` tool. Avoid `labbook_cli workspace read` for PDFs or other binary-like files.",
  "11. Canonical skills live under `/home/agent/.pi/agent/skills` or `/home/agent/.pi/agent/shared-skills`; do not trust or create shadow copies under `/workspace/skills`.",
  "12. To run scripts safely, install a curated capability pack and use `benchos-cli exec`; do not run ad hoc interpreter commands in the chat container.",
  "13. To access external sites, use `benchos-cli web fetch`; only BenchOS-allowlisted hosts are reachable.",
  "14. Do not install Python, Node, or OS packages at runtime; if a skill needs new packages, request a new curated capability pack instead.",
  "15. Only suggest clickable follow-up buttons when you can name 2-5 concrete next replies.",
  "16. When you do, append exactly one hidden HTML comment in this format: <!-- LABBOOK_UI: {\"actions\":[{\"id\":\"short-id\",\"label\":\"Button label\",\"value\":\"Exact reply text\",\"variant\":\"primary\"}]} -->",
  "17. Do not use yes/no buttons unless the user is making a true binary approval decision.",
  "18. Do not emit any LABBOOK_UI comment for open-ended questions."
].join("\n");
const BOOTSTRAP_REQUIRED_PROMPT = [
  "Bootstrap onboarding mode is active.",
  "1. Start with this exact first question: \"Hello <user>, can you answer several questions to help me be of assistance to you?\"",
  "2. Do not ask onboarding detail questions until the user explicitly agrees.",
  "3. Once the user agrees, ask exactly one focused onboarding question at a time in this order:",
  "   a) Preferred name",
  "   b) Role in lab/team",
  "   c) Research focus",
  "   d) Core workflows (3-5 bullets)",
  "   e) Preferred experimental conventions",
  "   f) Frequently used tools/instruments",
  "   g) Common stocks/buffers",
  "   h) Response style preferences",
  "   (Timezone is fixed: EST / US East Coast unless user explicitly requests otherwise.)",
  "4. After each user answer, immediately update USER.md, LAB.md, TOOLS.md, and STOCKS.md as appropriate.",
  "5. Do not store onboarding profile facts in memory files; keep them in USER.md, LAB.md, STOCKS.md, and TOOLS.md.",
  "6. Keep onboarding active until placeholder/template markers are removed."
].join("\n");
const BOOTSTRAP_PLACEHOLDER_MARKERS = [
  "CUSTOMIZE",
  "Onboarding consent: pending",
  "Preferred name: TODO",
  "Role: TODO",
  "Working preferences: TODO",
  "Research focus: TODO",
  "Core workflows: TODO",
  "Preferred experimental conventions: TODO",
  "Frequently used tools/instruments: TODO",
  "Common stocks/buffers: TODO"
];

function normalizeThinkingLevel(value, fallback = "high") {
  const normalized = asString(value).trim().toLowerCase();
  return VALID_THINKING_LEVELS.has(normalized) ? normalized : fallback;
}

function readStdin() {
  return new Promise((resolve, reject) => {
    const chunks = [];
    process.stdin.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    process.stdin.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
    process.stdin.on("error", reject);
  });
}

function asObject(value) {
  return value && typeof value === "object" ? value : {};
}

function asString(value) {
  return typeof value === "string" ? value : "";
}

function readOptionalTextFile(filePath, maxBytes = 65536) {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return "";
    if (stat.size > maxBytes) return "";
    return fs.readFileSync(filePath, "utf-8").trim();
  } catch {
    return "";
  }
}

function looksLikeBinaryBuffer(buffer, filePath) {
  const lowerPath = asString(filePath).toLowerCase();
  if (lowerPath.endsWith(".doc") || lowerPath.endsWith(".docx")) return true;
  if (lowerPath.endsWith(".ppt") || lowerPath.endsWith(".pptx")) return true;
  if (lowerPath.endsWith(".xls") || lowerPath.endsWith(".xlsx")) return true;
  if (lowerPath.endsWith(".zip") || lowerPath.endsWith(".gz") || lowerPath.endsWith(".tar")) return true;

  const sample = buffer.subarray(0, Math.min(buffer.length, 4096));
  if (sample.includes(0)) return true;
  const asciiPrintable = new Set([9, 10, 13]);
  let suspicious = 0;
  for (const byte of sample) {
    const printable = byte >= 32 && byte <= 126;
    if (!printable && !asciiPrintable.has(byte)) suspicious += 1;
  }
  return sample.length > 0 && suspicious / sample.length > 0.2;
}

function resolveWorkspacePath(inputPath) {
  const raw = asString(inputPath).trim();
  if (!raw) {
    throw new Error("Path is required.");
  }
  const absolute = path.resolve(WORKSPACE_DIR, raw);
  const relative = path.relative(WORKSPACE_DIR, absolute);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("Path must stay within /workspace.");
  }
  return absolute;
}

function isWithinDirectory(targetPath, rootDir) {
  const relative = path.relative(rootDir, targetPath);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function resolveShadowSkillPath(targetPath) {
  if (!isWithinDirectory(targetPath, WORKSPACE_SKILLS_DIR)) {
    return null;
  }
  const relativeSkillPath = path.relative(WORKSPACE_SKILLS_DIR, targetPath);
  const candidates = [
    path.join(USER_SKILLS_DIR, relativeSkillPath),
    path.join(SHARED_SKILLS_RUNTIME_DIR, relativeSkillPath),
    path.join(SHARED_SKILLS_CONTAINER_DIR, relativeSkillPath)
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function resolveReadablePath(inputPath) {
  const raw = asString(inputPath).trim();
  if (!raw) {
    throw new Error("Path is required.");
  }

  const absolute = path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(WORKSPACE_DIR, raw);
  const canonicalShadowPath = resolveShadowSkillPath(absolute);
  if (canonicalShadowPath) {
    return canonicalShadowPath;
  }

  const allowedRoots = [WORKSPACE_DIR, USER_SKILLS_DIR, SHARED_SKILLS_RUNTIME_DIR, SHARED_SKILLS_CONTAINER_DIR];
  if (allowedRoots.some((root) => isWithinDirectory(absolute, root))) {
    return absolute;
  }

  throw new Error(
    "Path must stay within /workspace or the canonical skill directories under /home/agent/.pi/agent."
  );
}

function resolveWritableWorkspacePath(inputPath) {
  const absolute = resolveWorkspacePath(inputPath);
  if (isWithinDirectory(absolute, WORKSPACE_SKILLS_DIR)) {
    throw new Error(
      "Do not read or write skill definitions under /workspace/skills. Use /home/agent/.pi/agent/skills as the source of truth."
    );
  }
  return absolute;
}

function detectImageMimeType(targetPath) {
  const lower = asString(targetPath).toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".webp")) return "image/webp";
  return null;
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

function truncateTextHead(content, maxLines = 2000, maxBytes = 50 * 1024) {
  const totalBytes = Buffer.byteLength(content, "utf-8");
  const lines = content.split("\n");
  const totalLines = lines.length;
  if (totalLines <= maxLines && totalBytes <= maxBytes) {
    return {
      content,
      truncated: false,
      truncatedBy: null,
      totalLines,
      totalBytes,
      outputLines: totalLines
    };
  }

  const firstLineBytes = Buffer.byteLength(lines[0] ?? "", "utf-8");
  if (firstLineBytes > maxBytes) {
    return {
      content: "",
      truncated: true,
      truncatedBy: "bytes",
      totalLines,
      totalBytes,
      outputLines: 0,
      firstLineExceedsLimit: true
    };
  }

  const outputLines = [];
  let outputBytes = 0;
  let truncatedBy = "lines";
  for (let index = 0; index < lines.length && index < maxLines; index += 1) {
    const line = lines[index];
    const lineBytes = Buffer.byteLength(line, "utf-8") + (index > 0 ? 1 : 0);
    if (outputBytes + lineBytes > maxBytes) {
      truncatedBy = "bytes";
      break;
    }
    outputLines.push(line);
    outputBytes += lineBytes;
  }

  return {
    content: outputLines.join("\n"),
    truncated: true,
    truncatedBy,
    totalLines,
    totalBytes,
    outputLines: outputLines.length,
    firstLineExceedsLimit: false
  };
}

async function extractPdfText(targetPath) {
  const pdfParseModule = await import("pdf-parse");
  const pdfParse = pdfParseModule?.default ?? pdfParseModule;
  const buffer = await fs.promises.readFile(targetPath);
  const parsed = await pdfParse(buffer);
  const text = asString(parsed?.text).replace(/\r\n/g, "\n").trim();
  const pageCount = Number.isFinite(Number(parsed?.numpages)) ? Number(parsed.numpages) : null;
  return {
    text,
    pageCount
  };
}

function createSafeReadTool() {
  return {
    name: "read",
    label: "read",
    description:
      "Read the contents of a file. Supports text files, images (jpg, png, gif, webp), and PDF files converted to text. Output is truncated to 2000 lines or 50KB. Use offset/limit for large files.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["path"],
      properties: {
        path: {
          type: "string",
          description: "Path to the file to read (relative or absolute)"
        },
        offset: {
          type: "integer",
          minimum: 1,
          description: "Line number to start reading from (1-indexed)"
        },
        limit: {
          type: "integer",
          minimum: 1,
          description: "Maximum number of lines to read"
        }
      }
    },
    execute: async (_toolCallId, params) => executeSafeRead(params)
  };
}

async function executeSafeRead(params) {
  const payload = asObject(params);
  const requestedPath = asString(payload.path);
  const absolutePath = resolveReadablePath(requestedPath);
  const stat = await fs.promises.stat(absolutePath);
  if (!stat.isFile()) {
    throw new Error(`Path is not a file: ${requestedPath}`);
  }

  const mimeType = detectImageMimeType(absolutePath);
  if (mimeType) {
    const buffer = await fs.promises.readFile(absolutePath);
    return {
      content: [
        { type: "text", text: `Read image file [${mimeType}]` },
        { type: "image", data: buffer.toString("base64"), mimeType }
      ]
    };
  }

  const lowerPath = absolutePath.toLowerCase();
  let textContent = "";
  let pdfHeaderNote = "";
  if (lowerPath.endsWith(".pdf")) {
    const parsed = await extractPdfText(absolutePath);
    textContent = parsed.text;
    const pageLabel = parsed.pageCount ? `${parsed.pageCount} pages` : "page count unknown";
    pdfHeaderNote = `[PDF text extracted from ${path.basename(absolutePath)}; ${pageLabel}. Prefer targeted reads and avoid loading the entire document if unnecessary.]\n\n`;
  } else {
    const buffer = await fs.promises.readFile(absolutePath);
    if (looksLikeBinaryBuffer(buffer, absolutePath)) {
      const name = path.basename(absolutePath);
      throw new Error(
        `Refusing to read binary file ${name} into model context. Convert it to text first or use metadata tools.`
      );
    }
    textContent = buffer.toString("utf-8");
  }

  const allLines = textContent.replace(/\r\n/g, "\n").split("\n");
  const totalLines = allLines.length;
  const offsetValue = Number(payload.offset);
  const limitValue = Number(payload.limit);
  const startLine = Number.isFinite(offsetValue) ? Math.max(0, offsetValue - 1) : 0;
  if (startLine >= allLines.length) {
    throw new Error(`Offset ${offsetValue} is beyond end of file (${allLines.length} lines total)`);
  }

  let selectedContent = allLines.slice(startLine).join("\n");
  let userLimitedLines;
  if (Number.isFinite(limitValue)) {
    const endLine = Math.min(startLine + limitValue, allLines.length);
    selectedContent = allLines.slice(startLine, endLine).join("\n");
    userLimitedLines = endLine - startLine;
  }

  const truncation = truncateTextHead(selectedContent);
  const startLineDisplay = startLine + 1;
  let outputText = truncation.content;

  if (truncation.firstLineExceedsLimit) {
    const firstLineSize = formatSize(Buffer.byteLength(allLines[startLine] ?? "", "utf-8"));
    outputText = `[Line ${startLineDisplay} is ${firstLineSize}, exceeds ${formatSize(50 * 1024)} limit. Narrow the read with a later offset.]`;
  } else if (truncation.truncated) {
    const endLineDisplay = startLineDisplay + truncation.outputLines - 1;
    const nextOffset = endLineDisplay + 1;
    outputText += truncation.truncatedBy === "lines"
      ? `\n\n[Showing lines ${startLineDisplay}-${endLineDisplay} of ${totalLines}. Use offset=${nextOffset} to continue.]`
      : `\n\n[Showing lines ${startLineDisplay}-${endLineDisplay} of ${totalLines} (${formatSize(50 * 1024)} limit). Use offset=${nextOffset} to continue.]`;
  } else if (userLimitedLines !== undefined && startLine + userLimitedLines < allLines.length) {
    const remaining = allLines.length - (startLine + userLimitedLines);
    const nextOffset = startLine + userLimitedLines + 1;
    outputText += `\n\n[${remaining} more lines in file. Use offset=${nextOffset} to continue.]`;
  }

  if (pdfHeaderNote) {
    outputText = `${pdfHeaderNote}${outputText}`.trim();
  }

  return {
    content: [{ type: "text", text: outputText }]
  };
}

function looksLikeBinaryText(value) {
  const text = asString(value);
  if (!text) return false;
  if (text.startsWith("%PDF-")) return true;
  let suspicious = 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    const allowedControl = code === 9 || code === 10 || code === 13;
    const printable = code >= 32 && code <= 126;
    if (!printable && !allowedControl) suspicious += 1;
  }
  return suspicious / Math.max(text.length, 1) > 0.1;
}

function sanitizeCommandStream(value, label) {
  const text = asString(value);
  if (!text.trim()) return "(empty)";
  if (looksLikeBinaryText(text)) {
    return `[${label} omitted: binary or unsafe output]`;
  }
  const truncation = truncateTextHead(text);
  if (!truncation.truncated) return text.trim();
  const header = truncation.content.trimEnd();
  if (truncation.outputLines <= 0) {
    return `[${label} omitted: output exceeded ${formatSize(50 * 1024)} limit]`;
  }
  const nextOffset = truncation.outputLines + 1;
  return `${header}\n\n[${label} truncated after ${truncation.outputLines} lines / ${formatSize(50 * 1024)}. Use a narrower command if more detail is needed; next line would be ${nextOffset}.]`;
}

function createSafeWriteTool(toolFactories) {
  const createWriteTool = toolFactories?.createWriteTool;
  if (typeof createWriteTool !== "function") return null;
  return createWriteTool(WORKSPACE_DIR, {
    operations: {
      writeFile: async (targetPath, content) => {
        const safePath = resolveWritableWorkspacePath(targetPath);
        await fs.promises.writeFile(safePath, content, "utf-8");
      },
      mkdir: async (targetDir) => {
        const safeDir = resolveWritableWorkspacePath(targetDir);
        await fs.promises.mkdir(safeDir, { recursive: true });
      }
    }
  });
}

function createSafeEditTool(toolFactories) {
  const createEditTool = toolFactories?.createEditTool;
  if (typeof createEditTool !== "function") return null;
  return createEditTool(WORKSPACE_DIR, {
    operations: {
      readFile: async (targetPath) => {
        const safePath = resolveWritableWorkspacePath(targetPath);
        return fs.promises.readFile(safePath);
      },
      writeFile: async (targetPath, content) => {
        const safePath = resolveWritableWorkspacePath(targetPath);
        await fs.promises.writeFile(safePath, content, "utf-8");
      },
      access: async (targetPath, mode) => {
        const safePath = resolveWritableWorkspacePath(targetPath);
        await fs.promises.access(safePath, mode);
      }
    }
  });
}

function parseJsonFile(filePath) {
  try {
    const raw = fs.readFileSync(filePath, "utf-8");
    if (!raw.trim()) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function emitEvent(event) {
  try {
    process.stdout.write(`${JSON.stringify(event)}\n`);
  } catch {
    // ignore stream serialization failures
  }
}

function buildSessionBootstrapPrompt() {
  const sections = [];
  const workspaceSections = [];

  for (const file of SESSION_BOOTSTRAP_FILES) {
    const absolutePath = path.join(WORKSPACE_DIR, file.relativePath);
    const content = readOptionalTextFile(absolutePath, 262144);
    if (!content) continue;
    workspaceSections.push(`## /workspace/${file.relativePath}\n\n${content}`);
  }

  if (workspaceSections.length > 0) {
    sections.push(
      [
        "# Workspace Session Bootstrap",
        "",
        "The following workspace files were loaded directly by the runtime at session start.",
        "Treat them as the initial source of truth for this session.",
        "",
        workspaceSections.join("\n\n")
      ].join("\n")
    );
  }

  const generatedPrompt = readOptionalTextFile(GENERATED_SESSION_CONTEXT_FILE, 262144);
  if (generatedPrompt) {
    sections.push(generatedPrompt);
  }

  return sections.join("\n\n").trim();
}

function shouldApplySessionBootstrap(sessionId) {
  const id = asString(sessionId).trim();
  if (!id) return false;
  const state = parseJsonFile(SESSION_BOOTSTRAP_STATE_PATH);
  const lastAppliedSessionId = asString(state?.lastAppliedSessionId).trim();
  return lastAppliedSessionId !== id;
}

function markSessionBootstrapApplied(sessionId) {
  const id = asString(sessionId).trim();
  if (!id) return;
  try {
    fs.writeFileSync(
      SESSION_BOOTSTRAP_STATE_PATH,
      `${JSON.stringify({ lastAppliedSessionId: id, updatedAt: new Date().toISOString() }, null, 2)}\n`,
      "utf-8"
    );
  } catch {
    // ignore marker persistence failures; prompt may re-apply next turn
  }
}

function fileContainsAnyMarker(filePath, markers) {
  const content = readOptionalTextFile(filePath, 512000);
  if (!content) return true;
  const lower = content.toLowerCase();
  return markers.some((marker) => lower.includes(marker.toLowerCase()));
}

function shouldEnableBootstrapMode() {
  const userFile = `${WORKSPACE_DIR}/USER.md`;
  const labFile = `${WORKSPACE_DIR}/LAB.md`;
  const userOrLabHasPlaceholders =
    fileContainsAnyMarker(userFile, BOOTSTRAP_PLACEHOLDER_MARKERS) ||
    fileContainsAnyMarker(labFile, BOOTSTRAP_PLACEHOLDER_MARKERS);
  return userOrLabHasPlaceholders;
}

function parseSlashCommand(prompt) {
  const trimmed = asString(prompt).trim();
  if (!trimmed.startsWith("/")) {
    return { command: null, prompt: trimmed };
  }

  const newlineIndex = trimmed.indexOf("\n");
  const firstLine = newlineIndex === -1 ? trimmed : trimmed.slice(0, newlineIndex);
  const remainder = newlineIndex === -1 ? "" : trimmed.slice(newlineIndex + 1).trim();

  const newMatch = firstLine.match(/^\/new(?:\s+(.*))?$/i);
  if (!newMatch) {
    return { command: null, prompt: trimmed };
  }

  const inlinePrompt = asString(newMatch[1]).trim();
  const nextPrompt = [inlinePrompt, remainder].filter(Boolean).join("\n\n").trim();
  return { command: "new", prompt: nextPrompt };
}

function normalizeModelName(modelName) {
  const trimmed = asString(modelName).trim();
  if (!trimmed) return "";
  const codexAliasMatch = /^gpt-codex-(\d+(?:\.\d+)*)(-.+)?$/i.exec(trimmed);
  if (codexAliasMatch) {
    const version = codexAliasMatch[1];
    const suffix = codexAliasMatch[2] ?? "";
    return `gpt-${version}-codex${suffix}`;
  }
  return trimmed;
}

function collectTextFragments(value, output) {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed) output.push(trimmed);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectTextFragments(item, output);
    return;
  }
  if (!value || typeof value !== "object") return;
  const record = value;

  // Prefer common message payload keys first.
  if ("text" in record) collectTextFragments(record.text, output);
  if ("value" in record) collectTextFragments(record.value, output);
  if ("content" in record) collectTextFragments(record.content, output);
  if ("message" in record) collectTextFragments(record.message, output);
  if ("delta" in record) collectTextFragments(record.delta, output);
  if ("errorMessage" in record) collectTextFragments(record.errorMessage, output);
  if ("error" in record) collectTextFragments(record.error, output);
}

function extractTextFromMessage(message) {
  const fragments = [];
  collectTextFragments(message, fragments);
  return fragments.join("\n").trim();
}

function extractLatestAssistantText(session) {
  const candidates = [];
  if (Array.isArray(session?.messages)) candidates.push(session.messages);
  if (Array.isArray(session?.state?.messages)) candidates.push(session.state.messages);
  for (const messages of candidates) {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const message = messages[i];
      if (message?.role !== "assistant") continue;
      const text = extractTextFromMessage(message);
      if (text) return text;
    }
  }
  return "";
}

function normalizeToolResultContent(message) {
  if (Array.isArray(message?.content) && message.content.length > 0) {
    return message.content;
  }

  const fallbackText =
    extractTextFromMessage(message?.details) ||
    extractTextFromMessage(message?.result) ||
    extractTextFromMessage(message?.error) ||
    extractTextFromMessage(message?.errorMessage) ||
    "Tool result content was missing in prior session history and was auto-repaired.";

  return [{ type: "text", text: fallbackText }];
}

function sanitizeSessionToolResults(session) {
  const collections = [];
  if (Array.isArray(session?.messages)) collections.push(session.messages);
  if (Array.isArray(session?.state?.messages) && session.state.messages !== session.messages) {
    collections.push(session.state.messages);
  }

  let repaired = 0;
  for (const messages of collections) {
    for (const message of messages) {
      if (!message || typeof message !== "object") continue;
      if (asString(message.role) !== "toolResult") continue;
      if (Array.isArray(message.content) && message.content.length > 0) continue;

      message.content = normalizeToolResultContent(message);
      if (typeof message.isError !== "boolean") {
        message.isError = false;
      }
      repaired += 1;
    }
  }

  return repaired;
}

function runCli(args, stdin, timeoutMs) {
  return new Promise((resolve) => {
    const child = spawn(CLI_PATH, args, {
      cwd: WORKSPACE_DIR,
      env: {
        ...process.env,
        LABBOOK_AGENT_TOKEN: process.env.BENCHOS_AGENT_TOKEN ?? "",
        LABBOOK_AGENT_USER_ID: process.env.BENCHOS_AGENT_USER_ID ?? "",
        LABBOOK_AGENT_USER_EMAIL: process.env.BENCHOS_AGENT_USER_EMAIL ?? "",
        LABBOOK_AGENT_USER_NAME: process.env.BENCHOS_AGENT_USER_NAME ?? "",
        LABBOOK_API_BASE_URL: process.env.BENCHOS_AGENT_LABBOOK_API_BASE_URL ?? ""
      },
      stdio: ["pipe", "pipe", "pipe"]
    });

    const stdoutChunks = [];
    const stderrChunks = [];
    let finished = false;
    const timer = setTimeout(() => {
      if (finished) return;
      child.kill("SIGKILL");
    }, timeoutMs);

    child.stdout.on("data", (chunk) => stdoutChunks.push(Buffer.from(chunk)));
    child.stderr.on("data", (chunk) => stderrChunks.push(Buffer.from(chunk)));

    child.on("close", (code) => {
      finished = true;
      clearTimeout(timer);
      resolve({
        ok: code === 0,
        exitCode: code ?? 1,
        stdout: Buffer.concat(stdoutChunks).toString("utf-8"),
        stderr: Buffer.concat(stderrChunks).toString("utf-8")
      });
    });

    child.on("error", (error) => {
      finished = true;
      clearTimeout(timer);
      resolve({
        ok: false,
        exitCode: 1,
        stdout: "",
        stderr: error instanceof Error ? error.message : String(error)
      });
    });

    if (stdin) {
      child.stdin.write(stdin);
    }
    child.stdin.end();
  });
}

function createLabbookCliTool() {
  function formatCliResult(commandArgs, result) {
    const stdout = sanitizeCommandStream(result?.stdout, "stdout");
    const stderr = sanitizeCommandStream(result?.stderr, "stderr");
    const exitCode = Number.isFinite(Number(result?.exitCode)) ? Number(result.exitCode) : 1;
    const command = [CLI_PATH, ...commandArgs].join(" ");
    const blocks = [
      `command: ${command}`,
      `ok: ${result?.ok ? "true" : "false"}`,
      `exitCode: ${exitCode}`,
      stdout ? `stdout:\n${stdout}` : "stdout: (empty)",
      stderr ? `stderr:\n${stderr}` : "stderr: (empty)"
    ];
    return blocks.join("\n\n");
  }

  return {
    name: "labbook_cli",
    label: "LabBook CLI",
    description:
      "Execute the BenchOS CLI inside the sandbox. Use this for LabBook operations, workspace management, and memory updates.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["args"],
      properties: {
        args: {
          type: "array",
          items: { type: "string" },
          minItems: 1,
          maxItems: 64,
          description: "CLI argument list, excluding the binary path."
        },
        stdin: {
          type: "string",
          description: "Optional text piped to CLI stdin."
        },
        timeoutMs: {
          type: "integer",
          minimum: 1000,
          maximum: 300000,
          description: "Command timeout in milliseconds."
        }
      }
    },
    execute: async (_toolCallId, params) => {
      const toResult = (text, details = {}) => ({
        content: [{ type: "text", text: asString(text) }],
        details
      });

      if (!fs.existsSync(CLI_PATH)) {
        return toResult(
          [`error: BenchOS CLI not found at ${CLI_PATH}`, `hint: Expected command: ${CLI_PATH} version`].join("\n"),
          { ok: false, cliPath: CLI_PATH, reason: "missing_cli" }
        );
      }
      const payload = asObject(params);
      const args = Array.isArray(payload.args) ? payload.args.map((value) => String(value)) : [];
      if (args.length === 0) {
        return toResult("error: args must contain at least one CLI argument.", {
          ok: false,
          cliPath: CLI_PATH,
          reason: "invalid_args"
        });
      }
      if (args[0] === "workspace" && args[1] === "read" && typeof args[2] === "string") {
        const safeReadResult = await executeSafeRead({ path: args[2] });
        return {
          content: safeReadResult.content,
          details: {
            ok: true,
            exitCode: 0,
            command: [CLI_PATH, ...args],
            intercepted: "workspace_read"
          }
        };
      }
      if (
        args[0] === "workspace" &&
        (args[1] === "write" || args[1] === "append" || args[1] === "mkdir") &&
        typeof args[2] === "string"
      ) {
        resolveWritableWorkspacePath(args[2]);
      }
      const stdin = asString(payload.stdin);
      const timeoutRaw = Number(payload.timeoutMs);
      const timeoutMs = Number.isFinite(timeoutRaw) ? Math.min(Math.max(timeoutRaw, 1000), 300000) : 120000;
      const cliResult = await runCli(args, stdin, timeoutMs);
      const text = formatCliResult(args, cliResult);
      return toResult(text, {
        ok: Boolean(cliResult?.ok),
        exitCode: Number.isFinite(Number(cliResult?.exitCode)) ? Number(cliResult.exitCode) : 1,
        command: [CLI_PATH, ...args],
        stdout: sanitizeCommandStream(cliResult?.stdout, "stdout"),
        stderr: sanitizeCommandStream(cliResult?.stderr, "stderr")
      });
    }
  };
}

function buildTools(toolFactories) {
  const explicitTools = [
    createSafeReadTool(),
    createSafeWriteTool(toolFactories),
    createSafeEditTool(toolFactories),
    typeof toolFactories?.createFindTool === "function" ? toolFactories.createFindTool(WORKSPACE_DIR) : null,
    typeof toolFactories?.createGrepTool === "function" ? toolFactories.createGrepTool(WORKSPACE_DIR) : null,
    typeof toolFactories?.createLsTool === "function" ? toolFactories.createLsTool(WORKSPACE_DIR) : null
  ].filter(Boolean);
  if (explicitTools.length > 0) return explicitTools;

  if (typeof toolFactories?.createCodingTools === "function") {
    const detectImageMimeType = async (targetPath) => {
      const lower = asString(targetPath).toLowerCase();
      if (lower.endsWith(".png")) return "image/png";
      if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
      if (lower.endsWith(".gif")) return "image/gif";
      if (lower.endsWith(".webp")) return "image/webp";
      return undefined;
    };
    const allTools = toolFactories.createCodingTools(WORKSPACE_DIR, {
      read: {
        operations: {
          readFile: async (targetPath) => {
            const buffer = await fs.promises.readFile(targetPath);
            if (looksLikeBinaryBuffer(buffer, targetPath)) {
              const name = path.basename(targetPath);
              throw new Error(
                `Refusing to read binary file ${name} into model context. Use metadata tools or convert it to text first.`
              );
            }
            return buffer;
          },
          access: async (targetPath, mode) => fs.promises.access(targetPath, mode),
          detectImageMimeType
        }
      }
    });
    if (Array.isArray(allTools) && allTools.length > 0) {
      return allTools.filter((tool) => tool?.name !== "bash");
    }
  }

  if (typeof toolFactories?.createReadOnlyTools === "function") {
    const detectImageMimeType = async (targetPath) => {
      const lower = asString(targetPath).toLowerCase();
      if (lower.endsWith(".png")) return "image/png";
      if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
      if (lower.endsWith(".gif")) return "image/gif";
      if (lower.endsWith(".webp")) return "image/webp";
      return undefined;
    };
    const readOnly = toolFactories.createReadOnlyTools(WORKSPACE_DIR, {
      read: {
        operations: {
          readFile: async (targetPath) => {
            const buffer = await fs.promises.readFile(targetPath);
            if (looksLikeBinaryBuffer(buffer, targetPath)) {
              const name = path.basename(targetPath);
              throw new Error(
                `Refusing to read binary file ${name} into model context. Use metadata tools or convert it to text first.`
              );
            }
            return buffer;
          },
          access: async (targetPath, mode) => fs.promises.access(targetPath, mode),
          detectImageMimeType
        }
      }
    });
    if (Array.isArray(readOnly)) return readOnly;
  }

  return [];
}

function buildBaseToolsOverride(tools) {
  const override = {};
  for (const tool of Array.isArray(tools) ? tools : []) {
    const name = asString(tool?.name);
    if (!name) continue;
    override[name] = tool;
  }
  return override;
}

function enforceBaseToolOverrides(session, tools) {
  if (!session || typeof session !== "object") {
    throw new Error("Agent session is not available for tool override enforcement.");
  }

  const baseToolsOverride = buildBaseToolsOverride(tools);
  const toolNames = Object.keys(baseToolsOverride);
  if (toolNames.length === 0) {
    throw new Error("No base tools were available to enforce.");
  }

  const canRebuildRuntime = typeof session._buildRuntime === "function";
  if (!canRebuildRuntime) {
    throw new Error("Agent session runtime does not support base tool overrides.");
  }

  session._baseToolsOverride = baseToolsOverride;
  session._initialActiveToolNames = toolNames;
  session._buildRuntime({
    activeToolNames: toolNames,
    includeAllExtensionTools: true
  });
}

async function main() {
  const raw = await readStdin();
  const payload = raw.trim() ? JSON.parse(raw) : {};
  const rawPrompt = asString(payload?.prompt).trim();
  if (!rawPrompt) {
    throw new Error("Missing prompt.");
  }
  const parsedCommand = parseSlashCommand(rawPrompt);
  const isResetCommand = parsedCommand.command === "new" || Boolean(payload?.resetSession);
  const prompt = parsedCommand.prompt || rawPrompt;

  const codingAgentPkg = await import("@mariozechner/pi-coding-agent");
  const toolFactories = codingAgentPkg;

  const createAgentSession = codingAgentPkg?.createAgentSession;
  const SessionManager = codingAgentPkg?.SessionManager;
  const DefaultResourceLoader = codingAgentPkg?.DefaultResourceLoader;
  if (typeof createAgentSession !== "function" || !SessionManager) {
    throw new Error("pi-coding-agent SDK exports were not found.");
  }

  const AuthStorage = codingAgentPkg?.AuthStorage;
  const ModelRegistry = codingAgentPkg?.ModelRegistry;
  if (!AuthStorage || !ModelRegistry) {
    throw new Error("AuthStorage/ModelRegistry exports were not found.");
  }

  const authPath = path.join(AGENT_DIR, "auth.json");
  const modelsPath = path.join(AGENT_DIR, "models.json");
  fs.mkdirSync(SESSION_DIR, { recursive: true });
  fs.mkdirSync(path.dirname(SESSION_BOOTSTRAP_STATE_PATH), { recursive: true });
  const authStorage =
    typeof AuthStorage.create === "function" ? AuthStorage.create(authPath) : new AuthStorage(authPath);
  const modelRegistry = new ModelRegistry(authStorage, modelsPath);
  let sessionManager;
  if (isResetCommand && typeof SessionManager.create === "function") {
    sessionManager = SessionManager.create(WORKSPACE_DIR, SESSION_DIR);
  } else {
    sessionManager =
      typeof SessionManager.continueRecent === "function"
        ? SessionManager.continueRecent(WORKSPACE_DIR, SESSION_DIR)
        : new SessionManager(WORKSPACE_DIR, SESSION_DIR);
  }

  let model;
  let resolvedModelName = MODEL_NAME;
  if (typeof modelRegistry.find === "function") {
    const candidates = [MODEL_NAME, normalizeModelName(MODEL_NAME)].filter(Boolean);
    for (const candidate of candidates) {
      model = modelRegistry.find(PROVIDER, candidate);
      if (model) {
        resolvedModelName = candidate;
        break;
      }
    }
  }

  if (isResetCommand && !parsedCommand.prompt) {
    // Persist the newly created session file immediately so continueRecent()
    // will resume this session on the next turn, without adding messages.
    if (typeof sessionManager?._rewriteFile === "function") {
      sessionManager._rewriteFile();
    }
    const sessionId = asString(
      typeof sessionManager?.getSessionId === "function" ? sessionManager.getSessionId() : sessionManager?.sessionId
    );
    const modelLabel = `${PROVIDER}/${resolvedModelName}`;
    emitEvent({
      type: "result",
      content: "Started a new session.",
      model: modelLabel,
      modelTier: MODEL_TIER,
      thinkingLevel: THINKING_LEVEL,
      sessionId,
      cliPath: CLI_PATH,
      enforcedCliOnly: true,
      reset: true
    });
    return;
  }

  const sessionIdBeforePrompt = asString(
    typeof sessionManager?.getSessionId === "function" ? sessionManager.getSessionId() : sessionManager?.sessionId
  );
  const sessionBootstrapPrompt = buildSessionBootstrapPrompt();
  const bootstrapPending = shouldEnableBootstrapMode();
  const applyStartupInstructions =
    Boolean(sessionIdBeforePrompt) && shouldApplySessionBootstrap(sessionIdBeforePrompt);
  const applySessionBootstrapPrompt =
    Boolean(sessionBootstrapPrompt) && Boolean(sessionIdBeforePrompt) && shouldApplySessionBootstrap(sessionIdBeforePrompt);

  const tools = buildTools(toolFactories);
  const customTools = [createLabbookCliTool()];
  const resourceLoader =
    typeof DefaultResourceLoader === "function" && applyStartupInstructions
      ? new DefaultResourceLoader({
          systemPromptOverride: (defaultPrompt) => {
            const sections = [asString(defaultPrompt).trim(), CLI_POLICY_PROMPT].filter(Boolean);
            if (bootstrapPending) {
              sections.push(BOOTSTRAP_REQUIRED_PROMPT);
            }
            if (applySessionBootstrapPrompt) {
              sections.push(sessionBootstrapPrompt);
            }
            return sections.join("\n\n");
          }
        })
      : undefined;
  if (resourceLoader && typeof resourceLoader.reload === "function") {
    await resourceLoader.reload();
  }

  const sessionResult = await createAgentSession({
    cwd: WORKSPACE_DIR,
    agentDir: AGENT_DIR,
    authStorage,
    modelRegistry,
    sessionManager,
    model,
    thinkingLevel: THINKING_LEVEL,
    tools,
    customTools,
    ...(resourceLoader ? { resourceLoader } : {})
  });
  const session = sessionResult?.session ?? sessionResult;
  if (!session || typeof session.prompt !== "function") {
    throw new Error("createAgentSession returned an invalid session object.");
  }
  if (
    model &&
    (!session.model || session.model.provider !== model.provider || session.model.id !== model.id) &&
    typeof session.setModel === "function"
  ) {
    await session.setModel(model);
  }
  if (session.thinkingLevel !== THINKING_LEVEL && typeof session.setThinkingLevel === "function") {
    session.setThinkingLevel(THINKING_LEVEL);
  }
  enforceBaseToolOverrides(session, tools);

  const repairedToolResults = sanitizeSessionToolResults(session);
  if (repairedToolResults > 0 && typeof sessionManager?._rewriteFile === "function") {
    sessionManager._rewriteFile();
  }

  let streamedAssistantText = "";
  let lastAssistantText = "";
  const unsubscribe =
    typeof session.subscribe === "function"
      ? session.subscribe((event) => {
          const type = asString(event?.type);
          if (!type) return;
          if (type === "message_update") {
            const role = asString(event?.message?.role);
            if (role !== "assistant") return;
            const deltaText = asString(event?.delta?.delta) || asString(event?.delta?.text);
            if (deltaText) {
              streamedAssistantText += deltaText;
              emitEvent({ type: "delta", delta: deltaText });
            }
          }
          if (type === "message_end") {
            const role = asString(event?.message?.role);
            if (role !== "assistant") return;
            const text = extractTextFromMessage(event?.message);
            if (text) lastAssistantText = text;
          }
        })
      : null;

  await session.prompt(prompt);
  const activeSessionId = asString(session?.id || session?.sessionId || sessionIdBeforePrompt || "");
  if (applyStartupInstructions && activeSessionId) {
    markSessionBootstrapApplied(activeSessionId);
  }
  if (typeof unsubscribe === "function") {
    unsubscribe();
  }

  const content =
    lastAssistantText.trim() ||
    streamedAssistantText.trim() ||
    extractLatestAssistantText(session).trim() ||
    "No response generated.";

  const sessionId = asString(session?.id || session?.sessionId || "");
  const activeModel = session?.model;
  const modelLabel = activeModel
    ? `${activeModel.provider}/${activeModel.id}`
    : `${PROVIDER}/${resolvedModelName}`;
  const diagnostics =
    content === "No response generated."
      ? {
          messageCount: Array.isArray(session?.messages) ? session.messages.length : 0,
          lastMessage:
            Array.isArray(session?.messages) && session.messages.length > 0
              ? JSON.stringify(session.messages[session.messages.length - 1], null, 2).slice(0, 4000)
              : null
        }
      : undefined;
  emitEvent({
    type: "result",
    content,
    model: modelLabel,
    modelTier: MODEL_TIER,
    thinkingLevel: session?.thinkingLevel ?? THINKING_LEVEL,
    sessionId,
    cliPath: CLI_PATH,
    enforcedCliOnly: true,
    diagnostics
  });
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stdout.write(`${JSON.stringify({ content: `Agent runtime error: ${message}`, error: message })}\n`);
  process.exit(1);
});
