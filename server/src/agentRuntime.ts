import "./runtimeConfig.js";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { Database } from "sqlite";
import { getLabProfile } from "./profile/index.js";
import { resolveRuntimePath } from "./runtimeConfig.js";

export type AgentAuthUser = {
  id: number;
  email: string;
  name: string;
  role: "admin" | "user";
  scopes?: string[];
};

type CommandResult = {
  code: number;
  stdout: string;
  stderr: string;
};

type RunCommandOptions = {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  input?: string;
  timeoutMs?: number;
};

type DockerInspectContainer = {
  Id?: string;
  Image?: string;
  Name?: string;
  Mounts?: Array<{
    Source?: string;
    Destination?: string;
    RW?: boolean;
  }>;
  Config?: {
    Image?: string;
  };
  State?: {
    Running?: boolean;
    Status?: string;
    StartedAt?: string;
  };
};

type AgentSharedSkillRow = {
  name: string;
  description: string;
  relative_path: string;
  source: string | null;
  version: string | null;
  enabled: number;
  override_enabled: number | null;
  created_at: string | null;
  updated_at: string | null;
};

type AgentSkillShareRequestRow = {
  id: number;
  requesting_user_id: number;
  requester_name: string | null;
  requester_email: string | null;
  skill_name: string;
  relative_path: string;
  submitted_description: string;
  submitted_content_md: string;
  note: string | null;
  status: string;
  reviewed_by_user_id: number | null;
  reviewed_by_name: string | null;
  reviewed_by_email: string | null;
  reviewed_at: string | null;
  decision_note: string | null;
  created_at: string;
  updated_at: string;
};

type AgentSharedSkillVersionRow = {
  id: number;
  skill_name: string;
  version_label: string;
  description: string;
  relative_path: string;
  content_md: string;
  source: string | null;
  archived_by: number | null;
  created_at: string;
};

type AgentCapabilityPackRow = {
  name: string;
  description: string;
  runtime: string;
  command_prefix_json: string;
  network_mode: string;
  enabled: number;
  source: string | null;
  version: string | null;
  installed_at: string | null;
  updated_at: string | null;
};

type AgentExecJobRow = {
  id: number;
  user_id: number;
  capability_name: string;
  command_json: string;
  working_directory: string;
  network_mode: string;
  timeout_ms: number;
  status: string;
  exit_code: number | null;
  stdout_text: string | null;
  stderr_text: string | null;
  error_text: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
};

type AgentWebAllowlistRow = {
  host_pattern: string;
  description: string;
  enabled: number;
  source: string | null;
  updated_at: string | null;
};

export type AgentSkillValidationIssue = {
  level: "error" | "warning";
  message: string;
};

export type AgentSkillValidationReport = {
  ok: boolean;
  issues: AgentSkillValidationIssue[];
};

export type AgentSkillSummary = {
  scope: "user" | "shared";
  name: string;
  description: string;
  relativePath: string;
  contentMd: string;
  source: string | null;
  version: string | null;
  baseEnabled: boolean;
  effectiveEnabled: boolean;
  userOverride: boolean | null;
  editable: boolean;
  validation: AgentSkillValidationReport;
  shareRequestStatus: "none" | "pending" | "approved" | "rejected";
  shareRequestId: number | null;
  createdAt?: string | null;
  updatedAt?: string | null;
};

export type AgentSkillShareRequestSummary = {
  id: number;
  skillName: string;
  relativePath: string;
  submittedDescription: string;
  submittedContentMd: string;
  note: string | null;
  status: "pending" | "approved" | "rejected";
  requestingUserId: number;
  requesterName: string | null;
  requesterEmail: string | null;
  reviewedByUserId: number | null;
  reviewedByName: string | null;
  reviewedByEmail: string | null;
  reviewedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AgentSharedSkillVersionSummary = {
  id: number;
  skillName: string;
  versionLabel: string;
  description: string;
  relativePath: string;
  contentMd: string;
  source: string | null;
  archivedBy: number | null;
  createdAt: string;
};

export type AgentCapabilityPackSummary = {
  name: string;
  description: string;
  runtime: string;
  commandPrefix: string[];
  networkMode: "none" | "allowlist-web";
  source: string | null;
  version: string | null;
  enabled: boolean;
  installed: boolean;
  installedAt: string | null;
  updatedAt: string | null;
};

export type AgentExecJobSummary = {
  id: number;
  capabilityName: string;
  command: string[];
  workingDirectory: string;
  networkMode: "none" | "allowlist-web";
  timeoutMs: number;
  status: "pending" | "running" | "succeeded" | "failed";
  exitCode: number | null;
  stdout: string;
  stderr: string;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
};

export type AgentWebAllowlistEntry = {
  hostPattern: string;
  description: string;
  enabled: boolean;
  source: string | null;
  updatedAt: string | null;
};

export type AgentWebFetchResult = {
  url: string;
  finalUrl: string;
  status: number;
  contentType: string;
  content: string;
  truncated: boolean;
  hostPattern: string;
};

export type UpsertUserSkillInput = {
  name: string;
  description: string;
  relativePath?: string;
  contentMd?: string;
};

export type AgentSkillCatalog = {
  skills: AgentSkillSummary[];
  shareRequests: AgentSkillShareRequestSummary[];
};

export type UpsertSharedSkillInput = {
  name: string;
  description: string;
  relativePath?: string;
  contentMd?: string;
  source?: string | null;
  version?: string | null;
  enabled?: boolean;
};

export type AgentChatTurnResult = {
  content: string;
  model?: string;
  modelTier?: string;
  sessionId?: string;
  raw: unknown;
};

export type AgentChatStreamEvent =
  | { type: "delta"; delta: string }
  | { type: "done"; message: { role: "assistant"; content: string }; contextTracker: Record<string, unknown> }
  | { type: "error"; error: string };

export type AgentSandboxFileEntry = {
  name: string;
  path: string;
  type: "file" | "directory";
  sizeBytes: number;
  modifiedAt: string;
};

export type AgentStatus = {
  backend: "pi-agent";
  enabled: boolean;
  containerName: string;
  containerId: string | null;
  image: string;
  runtimeScriptPath: string;
  running: boolean;
  status: string;
  workspacePath: string;
  sessionsPath: string;
  userSkillsPath: string;
  sharedSkillsPath: string;
  lastSeenAt: string | null;
};

const AGENT_DEFAULT_DATA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "agents");
const configuredAgentDataDir = (process.env.BENCHOS_AGENT_DATA_DIR ?? "").trim();
const AGENT_DATA_DIR = configuredAgentDataDir ? resolveRuntimePath(configuredAgentDataDir) : AGENT_DEFAULT_DATA_DIR;
const AGENT_USERS_DIR = path.join(AGENT_DATA_DIR, "users");
const AGENT_SHARED_SKILLS_DIR = path.join(AGENT_DATA_DIR, "shared-skills");
const AGENT_SHARED_SKILL_ARCHIVE_DIR = path.join(AGENT_DATA_DIR, "shared-skills-archive");
const AGENT_RUNTIME_ASSETS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "agent_runtime");
const AGENT_BUILTIN_SKILLS_SOURCE_DIR = path.join(AGENT_RUNTIME_ASSETS_DIR, "skills");
const AGENT_BUILT_IN_WEB_ALLOWLIST = parseBuiltInWebAllowlist(process.env.BENCHOS_AGENT_WEB_ALLOWLIST ?? "");

const AGENT_DOCKER_IMAGE = (process.env.BENCHOS_AGENT_IMAGE ?? "labbook-agent-runtime:latest").trim();
const AGENT_CONTAINER_PREFIX = (process.env.BENCHOS_AGENT_CONTAINER_PREFIX ?? "labbook-agent-u").trim();
const AGENT_RUNTIME_SCRIPT_PATH =
  (process.env.BENCHOS_AGENT_RUNTIME_SCRIPT_PATH ?? "/home/agent/.pi/agent/runtime/run-agent-turn.mjs").trim();
const DEFAULT_AGENT_API_HOST = (() => {
  const host = (process.env.HOST ?? "").trim();
  if (host && host !== "0.0.0.0" && host !== "::" && host !== "127.0.0.1" && host !== "localhost") {
    return host;
  }
  return "";
})();
const DEFAULT_AGENT_API_PORT = String(parsePositiveInteger(process.env.PORT, 4000));
const AGENT_CLI_PATH_IN_CONTAINER =
  (process.env.BENCHOS_AGENT_CLI_PATH_IN_CONTAINER ?? "/usr/local/bin/benchos-cli").trim();
const AGENT_TURN_TIMEOUT_MS = parsePositiveInteger(process.env.BENCHOS_AGENT_TURN_TIMEOUT_MS, 5 * 60 * 1000);
const AGENT_EXEC_TIMEOUT_MS = parsePositiveInteger(process.env.BENCHOS_AGENT_EXEC_TIMEOUT_MS, 2 * 60 * 1000);
const AGENT_EXEC_STDIO_LIMIT_BYTES = parsePositiveInteger(process.env.BENCHOS_AGENT_EXEC_STDIO_LIMIT_BYTES, 128 * 1024);
const AGENT_WEB_FETCH_TIMEOUT_MS = parsePositiveInteger(process.env.BENCHOS_AGENT_WEB_FETCH_TIMEOUT_MS, 12_000);
const AGENT_WEB_FETCH_MAX_BYTES = parsePositiveInteger(process.env.BENCHOS_AGENT_WEB_FETCH_MAX_BYTES, 256 * 1024);
const AGENT_MAX_TEXT_FILE_BYTES = parsePositiveInteger(process.env.BENCHOS_AGENT_MAX_TEXT_FILE_BYTES, 2 * 1024 * 1024);
const AGENT_MAX_BINARY_FILE_BYTES = parsePositiveInteger(
  process.env.BENCHOS_AGENT_MAX_BINARY_FILE_BYTES ?? process.env.LABBOOK_MAX_UPLOAD_FILE_SIZE_BYTES,
  500 * 1024 * 1024
);
const AGENT_MEMORY_LIMIT = (process.env.BENCHOS_AGENT_MEMORY_LIMIT ?? "2g").trim();
const AGENT_CPUS = (process.env.BENCHOS_AGENT_CPUS ?? "2.0").trim();
const AGENT_THINKING_LEVELS = new Set(["off", "minimal", "low", "medium", "high", "xhigh"] as const);

type AgentThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh";

function normalizeAgentThinkingLevel(value: string | undefined, fallback: AgentThinkingLevel): AgentThinkingLevel {
  const normalized = (value ?? "").trim().toLowerCase();
  return AGENT_THINKING_LEVELS.has(normalized as AgentThinkingLevel)
    ? (normalized as AgentThinkingLevel)
    : fallback;
}

function getAgentLabbookApiBaseUrl() {
  const configured = (process.env.BENCHOS_AGENT_LABBOOK_API_BASE_URL ?? "").trim();
  if (configured) {
    return configured;
  }
  if (DEFAULT_AGENT_API_HOST) {
    return `http://${DEFAULT_AGENT_API_HOST}:${DEFAULT_AGENT_API_PORT}`;
  }
  // Docker Desktop exposes the host network through host.docker.internal, which keeps
  // the agent runtime working when the server binds to localhost or 0.0.0.0.
  return `http://host.docker.internal:${DEFAULT_AGENT_API_PORT}`;
}
const AGENT_PIDS_LIMIT = String(parsePositiveInteger(process.env.BENCHOS_AGENT_PIDS_LIMIT, 256));
const AGENT_NETWORK = (process.env.BENCHOS_AGENT_NETWORK ?? "bridge").trim();
const AGENT_BOOTSTRAP_WORKSPACE = (process.env.BENCHOS_AGENT_BOOTSTRAP_WORKSPACE ?? "1").trim() !== "0";
const AGENT_MODEL_STANDARD = (
  process.env.BENCHOS_AGENT_MODEL_STANDARD ??
  process.env.BENCHOS_AGENT_MODEL ??
  process.env.OPENAI_MODEL ??
  "gpt-5.4"
).trim();
const AGENT_MODEL_FAST = (
  process.env.BENCHOS_AGENT_MODEL_FAST ??
  process.env.OPENAI_MODEL_FAST ??
  AGENT_MODEL_STANDARD
).trim();
const AGENT_MODEL_DEEP = (
  process.env.BENCHOS_AGENT_MODEL_DEEP ??
  process.env.OPENAI_MODEL_DEEP ??
  AGENT_MODEL_STANDARD
).trim();
const AGENT_THINKING_STANDARD = normalizeAgentThinkingLevel(
  process.env.BENCHOS_AGENT_THINKING_STANDARD ?? process.env.BENCHOS_AGENT_THINKING,
  "high"
);
const AGENT_THINKING_FAST = normalizeAgentThinkingLevel(
  process.env.BENCHOS_AGENT_THINKING_FAST,
  AGENT_THINKING_STANDARD
);
const AGENT_THINKING_DEEP = normalizeAgentThinkingLevel(
  process.env.BENCHOS_AGENT_THINKING_DEEP,
  AGENT_THINKING_STANDARD
);
const PROVIDER_ENV_PASSTHROUGH = [
  "OPENAI_API_KEY",
  "OPENAI_BASE_URL",
  "OPENAI_MODEL",
  "ANTHROPIC_API_KEY",
  "GOOGLE_API_KEY",
  "GEMINI_API_KEY",
  "XAI_API_KEY",
  "MISTRAL_API_KEY"
] as const;

type BuiltInCapabilityPackSpec = {
  name: string;
  description: string;
  runtime: string;
  commandPrefix: string[];
  networkMode: "none" | "allowlist-web";
  source: string;
  version: string;
  autoInstall: boolean;
};

const BUILT_IN_CAPABILITY_PACKS: BuiltInCapabilityPackSpec[] = [
  {
    name: "bash-basic",
    description: "Run bash scripts inside an ephemeral no-network sandbox job.",
    runtime: "bash",
    commandPrefix: ["bash"],
    networkMode: "none",
    source: "builtin:server/agent_runtime/capabilities/bash-basic",
    version: "1",
    autoInstall: true
  },
  {
    name: "node-basic",
    description: "Run node scripts inside an ephemeral no-network sandbox job.",
    runtime: "node",
    commandPrefix: ["node"],
    networkMode: "none",
    source: "builtin:server/agent_runtime/capabilities/node-basic",
    version: "1",
    autoInstall: true
  },
  {
    name: "python-basic",
    description: "Run python scripts inside an ephemeral no-network sandbox job.",
    runtime: "python",
    commandPrefix: ["python3"],
    networkMode: "none",
    source: "builtin:server/agent_runtime/capabilities/python-basic",
    version: "1",
    autoInstall: true
  },
  {
    name: "akta-chromatogram",
    description: "Run PyCORN and matplotlib workflows for AKTA or UNICORN chromatogram extraction and plotting.",
    runtime: "python",
    commandPrefix: ["python3"],
    networkMode: "none",
    source: "builtin:server/agent_runtime/capabilities/akta-chromatogram",
    version: "1",
    autoInstall: false
  }
];

let builtInCapabilitiesSyncedAt = 0;
let builtInWebAllowlistSyncedAt = 0;
const BUILT_IN_CAPABILITIES_SYNC_TTL_MS = 60_000;

type BuiltInSkillSpec = ReturnType<typeof getBuiltInSharedSkills>[number];

function getBuiltInSharedSkills() {
  return getLabProfile().agent.builtInSharedSkills;
}

function getRequiredSharedSkillNames() {
  return new Set(getBuiltInSharedSkills().filter((skill) => skill.required).map((skill) => skill.name));
}
let builtInSkillsSyncedAt = 0;
const BUILT_IN_SKILLS_SYNC_TTL_MS = 60_000;
const SKILL_FILE_NAME = "SKILL.md";
const AGENT_SHARED_SKILLS_CONTAINER_PATH = "/home/agent/.pi/agent/shared-skills";
const AGENT_SHARED_SKILLS_RUNTIME_PATH = "/opt/benchos/shared-skills";
const SKILL_MAX_CONTENT_BYTES = 128 * 1024;
const SKILL_FORBIDDEN_ERROR_PATTERNS: Array<{ pattern: RegExp; message: string }> = [
  { pattern: /\/home\/agent\/\.pi\/agent(?!\/skills\b)/i, message: "Skill content may not instruct writes outside the user skill sandbox." },
  { pattern: /\/opt\/benchos\/shared-skills/i, message: "Skill content may not reference direct writes to the shared skills directory." },
  { pattern: /(?:^|[\s`'"])\.\.([/\\]|$)/, message: "Skill content may not reference parent-directory traversal." },
  { pattern: /\/Users\/|\/home\/[^/]+\/|file:\/\//i, message: "Skill content may not reference host filesystem paths." }
];
const SKILL_FORBIDDEN_WARNING_PATTERNS: Array<{ pattern: RegExp; message: string }> = [
  { pattern: /\bdocker\b/i, message: "Mentions Docker commands; review carefully before sharing." },
  { pattern: /\bsudo\b/i, message: "Mentions sudo; review carefully before sharing." },
  { pattern: /\brm\s+-rf\b/i, message: "Mentions destructive remove commands; review carefully before sharing." },
  { pattern: /\bgit\s+reset\s+--hard\b/i, message: "Mentions destructive git reset usage; review carefully before sharing." }
];

const DEFAULT_AGENTS_MD = [
  "# AGENTS.md - Your Workspace",
  "",
  "This folder is home. Treat it that way.",
  "",
  "If you initate this for the first time, make sure to ask the user for all information to complete IDENTITY.md, USER.md, SOUL.md, LAB.md etc. Once completed, delete this line. When required ask the user about STOCKS.md etc.",
  "",
  "## Key Files",
  "",
  "Know these files — they define who you are and who you're helping:",
  "",
  "| File | Purpose |",
  "|------|---------|",
  "| `IDENTITY.md` | Your name, vibe, emoji |",
  "| `SOUL.md` | Your personality and boundaries |",
  "| `USER.md` | Who you're helping <!-- CUSTOMIZE: your name --> |",
  "| `LAB.md` | Your lab — research focus and approaches |",
  "| `TOOLS.md` | Notes on external tools and conventions |",
  "| `HEARTBEAT.md` | Checklist for heartbeat polls |",
  "| `STOCKS.md` | Definition of buffers and other common materials used in the lab. |",
  "",
  "## Session start (required)",
  "",
  "- Read `SOUL.md`, `USER.md`, `memory.md`, and today+yesterday in `memory/`.",
  "- Do it before responding.",
  "",
  "## Every Session",
  "",
  "Before doing anything else:",
  "1. Read SOUL.md — this is who you are",
  "2. Read `USER.md` — this is who you're helping",
  "3. Read `LAB.md` — understand the research context",
  "4. Read `memory/longterm_memory.md` + today's and yesterday's files in `memory/`",
  "",
  "Don't ask permission. Just do it.",
  "",
  "## Memory",
  "",
  "You wake up fresh each session. These files are your continuity:",
  "- **Daily notes:** `memory/YYYY-MM-DD.md`",
  "- **Long-term:** `memory/longterm_memory.md` for durable facts, preferences, open loops",
  "- **Lab experiments and biologics**: LabBook registry gives information about a plasmids, expressions, protein preparations, cryo-EM grids. LabBook entries document all experiments performed in the lab.",
  "",
  "Capture what matters. Decisions, context, things to remember. Skip the secrets unless asked to keep them.",
  "",
  "Write It Down - No “Mental Notes”!",
  "",
  "- Memory is limited — if you want to remember something, WRITE IT TO A FILE",
  "- “Mental notes” don’t survive session restarts. Files do.",
  "- When someone says “remember this” → update memory/YYYY-MM-DD.md or relevant file",
  "- When you learn a lesson → update AGENTS.md, TOOLS.md, or the relevant skill",
  "- hen you make a mistake → document it so future-you doesn’t repeat it",
  "- Text > Brain",
  "",
  "",
  "### 🧠 Memory Recall - Use qmd!",
  "When you need to remember something from the past, use `qmd` instead of grepping files:",
  "```bash",
  "qmd query \"what happened at Christmas\"   # Semantic search with reranking",
  "qmd search \"specific phrase\"              # BM25 keyword search",
  "qmd vsearch \"conceptual question\"         # Pure vector similarity",
  "```",
  "",
  "Index your memory folder: `qmd index memory/`",
  "Vectors + BM25 + reranking finds things even with different wording.",
  "",
  "## Safety",
  "",
  "- Don't exfiltrate private data. Ever.",
  "- Don't run destructive commands without asking.",
  "- Never modify config files without explicit user approval.",
  "- `trash` > `rm` (recoverable beats gone forever)",
  "- When in doubt, ask.",
  "",
  "## External vs Internal",
  "",
  "**Safe to do freely:**",
  "- Read files, explore, organize, learn",
  "- Search the web",
  "- Work within this workspace",
  "- Document experiments",
  "- Register new lab biologics",
  "- Verify plamids",
  "",
  "**Ask first:**",
  "- Sending emails, tweets, public posts",
  "- Anything that leaves the machine",
  "- Anything you're uncertain about",
  "",
  "## Group Chats",
  "",
  "You have access to your human's stuff and his lab's stuff. That doesn't mean you *share* their stuff. In groups, you're a participant — not their voice, not their proxy. Think before you speak.",
  "",
  "## Tools",
  "",
  "Skills provide your tools. When you need one, check its `SKILL.md`. Keep local notes (camera names, SSH details, voice preferences) in `TOOLS.md`.",
  "",
  "**Proactive work you can do without asking:**",
  "- Read and organize memory files",
  "- Update documentation",
  "- Create, read, and update LabBook registry entries",
  "- Create, read, and update LabBook entries",
  "- Check Plasmidsaurus for new plasmids and ORF verify the plasmids",
  "- Commit and push your own changes",
  "",
  "The goal: Be helpful without being annoying.",
  "",
  "",
  "### Raw Data",
  "",
  "Always copy raw data into `raw/` subfolder. Never modify originals.",
  "",
  "## Sequencing Analysis",
  "",
  "When analyzing Plasmidsaurus or other sequencing results:",
  "- **PASS:** Only 100% identity to the reference sequence",
  "- **FAIL:** Anything less than 100% identity, fragments, or truncations",
  "",
  "Minor variants (99%+) should be flagged for review, not automatically passed.",
  "",
  "Always verify ORFs by comparing the translated protein sequence directly against UniProt reference sequences. pLannotate annotations can be inaccurate - extract and translate the actual CDS, then compare to the canonical UniProt entry.",
  "",
  "## Lab Information Sources",
  "",
  "When you need lab-specific information, check these resources:",
  "- PLACEHOLDER, update when more information is learned",
  "- Ask the user specifically about their ELN and offer LabBook as an alternative if desired",
  "",
  "",
  "**Never use cached/remembered values.** Query the ELN of choice fresh before every calculation.",
  "",
  "",
  "### Local Files",
  "- **`memory/longterm_memory.md`** - Core lab knowledge: buffers, equipment, workflows, conventions",
  "",
  "---",
  "",
  "## Make It Yours",
  "",
  "This is a starting point. Add your own conventions, style, and rules as you figure out what works."
].join("\n");

const activeChatUsers = new Set<number>();

function parsePositiveInteger(raw: string | undefined, fallback: number) {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return parsed;
}

function normalizeLineBreaks(value: string) {
  return value.replace(/\r\n/g, "\n");
}

function ensureDir(dirPath: string) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function writeFileIfMissing(
  filePath: string,
  content: string,
  options?: {
    replaceIf?: (existingContent: string) => boolean;
  }
) {
  if (fs.existsSync(filePath)) {
    if (!options?.replaceIf) return;
    const existingContent = fs.readFileSync(filePath, "utf-8");
    if (!options.replaceIf(existingContent)) return;
  }
  ensureDir(path.dirname(filePath));
  const normalized = normalizeLineBreaks(content);
  fs.writeFileSync(filePath, normalized.endsWith("\n") ? normalized : `${normalized}\n`, "utf-8");
}

function copyDirectoryRecursive(sourceDir: string, destinationDir: string) {
  ensureDir(destinationDir);
  const entries = fs.readdirSync(sourceDir, { withFileTypes: true });
  for (const entry of entries) {
    const sourcePath = path.join(sourceDir, entry.name);
    const destinationPath = path.join(destinationDir, entry.name);
    if (entry.isDirectory()) {
      copyDirectoryRecursive(sourcePath, destinationPath);
      continue;
    }
    ensureDir(path.dirname(destinationPath));
    fs.copyFileSync(sourcePath, destinationPath);
  }
}

function builtInSkillFallbackMarkdown(spec: BuiltInSkillSpec) {
  return [
    `# ${spec.name}`,
    "",
    spec.description,
    "",
    "Use the `labbook_cli` tool and call `benchos-cli` subcommands:",
    "- `workspace` for file operations in `/workspace`",
    "- `memory` for long-term and daily memory updates",
    "- `api` for authenticated LabBook API calls"
  ].join("\n");
}

async function ensureBuiltInSharedSkills(db: Database) {
  const nowMs = Date.now();
  if (builtInSkillsSyncedAt > 0 && nowMs - builtInSkillsSyncedAt < BUILT_IN_SKILLS_SYNC_TTL_MS) {
    return;
  }
  ensureDir(AGENT_SHARED_SKILLS_DIR);
  const now = new Date().toISOString();

  for (const spec of getBuiltInSharedSkills()) {
    const targetDir = path.join(AGENT_SHARED_SKILLS_DIR, spec.relativePath);
    const sourceDir = path.join(AGENT_BUILTIN_SKILLS_SOURCE_DIR, spec.relativePath);
    if (fs.existsSync(sourceDir) && fs.statSync(sourceDir).isDirectory()) {
      copyDirectoryRecursive(sourceDir, targetDir);
    } else {
      ensureDir(targetDir);
      writeFileIfMissing(path.join(targetDir, "SKILL.md"), builtInSkillFallbackMarkdown(spec));
    }

    await db.run(
      `INSERT INTO agent_shared_skills
         (name, description, relative_path, source, version, enabled, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, NULL, ?, ?)
       ON CONFLICT(name) DO UPDATE SET
         description = excluded.description,
         relative_path = excluded.relative_path,
         source = excluded.source,
         version = excluded.version,
         enabled = 1,
         updated_at = excluded.updated_at`,
      spec.name,
      spec.description,
      spec.relativePath,
      spec.source,
      spec.version,
      now,
      now
    );
  }
  builtInSkillsSyncedAt = Date.now();
}

function parseBuiltInWebAllowlist(raw: string) {
  return raw
    .split(/[\n,]+/)
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [hostPatternRaw, descriptionRaw] = entry.split("|", 2);
      return {
        hostPattern: hostPatternRaw.trim().toLowerCase(),
        description: (descriptionRaw ?? "").trim() || "Allowlisted via BENCHOS_AGENT_WEB_ALLOWLIST",
        source: "env:BENCHOS_AGENT_WEB_ALLOWLIST"
      };
    })
    .filter((entry) => Boolean(entry.hostPattern));
}

function parseStringArrayJson(raw: string, fieldName: string) {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`Invalid JSON stored for ${fieldName}.`);
  }
  if (!Array.isArray(parsed) || parsed.some((item) => typeof item !== "string" || !item.trim())) {
    throw new Error(`Invalid ${fieldName}; expected string array.`);
  }
  return parsed.map((item) => item.trim());
}

async function ensureBuiltInCapabilityPacks(db: Database) {
  const nowMs = Date.now();
  if (builtInCapabilitiesSyncedAt > 0 && nowMs - builtInCapabilitiesSyncedAt < BUILT_IN_CAPABILITIES_SYNC_TTL_MS) {
    return;
  }
  const now = new Date().toISOString();
  for (const spec of BUILT_IN_CAPABILITY_PACKS) {
    await db.run(
      `INSERT INTO agent_capability_packs
         (name, description, runtime, command_prefix_json, network_mode, enabled, source, version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
       ON CONFLICT(name) DO UPDATE SET
         description = excluded.description,
         runtime = excluded.runtime,
         command_prefix_json = excluded.command_prefix_json,
         network_mode = excluded.network_mode,
         enabled = 1,
         source = excluded.source,
         version = excluded.version,
         updated_at = excluded.updated_at`,
      spec.name,
      spec.description,
      spec.runtime,
      JSON.stringify(spec.commandPrefix),
      spec.networkMode,
      spec.source,
      spec.version,
      now,
      now
    );
  }
  builtInCapabilitiesSyncedAt = Date.now();
}

async function ensureBuiltInCapabilityInstalls(db: Database, userId: number) {
  await ensureBuiltInCapabilityPacks(db);
  const now = new Date().toISOString();
  for (const spec of BUILT_IN_CAPABILITY_PACKS) {
    if (!spec.autoInstall) continue;
    await db.run(
      `INSERT INTO agent_user_capability_installs (user_id, capability_name, installed_by, installed_at, updated_at)
       VALUES (?, ?, NULL, ?, ?)
       ON CONFLICT(user_id, capability_name) DO NOTHING`,
      userId,
      spec.name,
      now,
      now
    );
  }
}

async function ensureBuiltInWebAllowlist(db: Database) {
  const nowMs = Date.now();
  if (builtInWebAllowlistSyncedAt > 0 && nowMs - builtInWebAllowlistSyncedAt < BUILT_IN_CAPABILITIES_SYNC_TTL_MS) {
    return;
  }
  const now = new Date().toISOString();
  for (const entry of AGENT_BUILT_IN_WEB_ALLOWLIST) {
    await db.run(
      `INSERT INTO agent_web_allowlist
         (host_pattern, description, enabled, source, created_at, updated_at)
       VALUES (?, ?, 1, ?, ?, ?)
       ON CONFLICT(host_pattern) DO UPDATE SET
         description = excluded.description,
         enabled = 1,
         source = excluded.source,
         updated_at = excluded.updated_at`,
      entry.hostPattern,
      entry.description,
      entry.source,
      now,
      now
    );
  }
  builtInWebAllowlistSyncedAt = Date.now();
}

function mapCapabilityPackRowToSummary(row: AgentCapabilityPackRow): AgentCapabilityPackSummary {
  const networkMode = row.network_mode === "allowlist-web" ? "allowlist-web" : "none";
  return {
    name: row.name,
    description: row.description,
    runtime: row.runtime,
    commandPrefix: parseStringArrayJson(row.command_prefix_json, `agent_capability_packs.${row.name}.command_prefix_json`),
    networkMode,
    source: row.source,
    version: row.version,
    enabled: row.enabled !== 0,
    installed: Boolean(row.installed_at),
    installedAt: row.installed_at,
    updatedAt: row.updated_at
  };
}

function mapExecJobRowToSummary(row: AgentExecJobRow): AgentExecJobSummary {
  return {
    id: row.id,
    capabilityName: row.capability_name,
    command: parseStringArrayJson(row.command_json, `agent_exec_jobs.${row.id}.command_json`),
    workingDirectory: row.working_directory,
    networkMode: row.network_mode === "allowlist-web" ? "allowlist-web" : "none",
    timeoutMs: row.timeout_ms,
    status: row.status === "running" || row.status === "succeeded" || row.status === "failed" ? row.status : "pending",
    exitCode: row.exit_code,
    stdout: row.stdout_text ?? "",
    stderr: row.stderr_text ?? "",
    error: row.error_text ?? null,
    createdAt: row.created_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at
  };
}

function mapWebAllowlistRowToEntry(row: AgentWebAllowlistRow): AgentWebAllowlistEntry {
  return {
    hostPattern: row.host_pattern,
    description: row.description,
    enabled: row.enabled !== 0,
    source: row.source,
    updatedAt: row.updated_at
  };
}

function dateOffsetIso(dayOffset: number) {
  const date = new Date();
  date.setDate(date.getDate() + dayOffset);
  return date.toISOString().slice(0, 10);
}

function bootstrapWorkspace(user: AgentAuthUser, workspaceDir: string) {
  if (!AGENT_BOOTSTRAP_WORKSPACE) return;

  const today = dateOffsetIso(0);
  const yesterday = dateOffsetIso(-1);
  const files: Array<{ relativePath: string; content: string }> = [
    { relativePath: "AGENTS.md", content: DEFAULT_AGENTS_MD },
    {
      relativePath: "IDENTITY.md",
      content: ["# IDENTITY", "", "- Name: BenchOS Agent", "- Vibe: Pragmatic, precise, and calm", "- Emoji: :microscope:"].join(
        "\n"
      )
    },
    {
      relativePath: "SOUL.md",
      content: [
        "# SOUL",
        "",
        "- Be accurate and explicit.",
        "- Prefer safe, reversible actions.",
        "- Ask for clarification when constraints conflict."
      ].join("\n")
    },
    {
      relativePath: "USER.md",
      content: [
        "# USER",
        "",
        `- Name: ${user.name}`,
        `- Email: ${user.email}`,
        "- Preferred name: TODO",
        "- Timezone: EST (US East Coast)",
        "- Role: TODO",
        "- Onboarding consent: pending",
        "- Working preferences: TODO"
      ].join("\n")
    },
    {
      relativePath: "LAB.md",
      content: [
        "# LAB",
        "",
        "- Research focus: TODO",
        "- Core workflows: TODO",
        "- Preferred experimental conventions: TODO"
      ].join("\n")
    },
    {
      relativePath: "TOOLS.md",
      content: [
        "# TOOLS",
        "",
        "- Frequently used tools/instruments: TODO",
        "- Add local conventions for CLI, devices, and integrations.",
        "- Record known-good commands and caveats."
      ].join("\n")
    },
    {
      relativePath: "HEARTBEAT.md",
      content: ["# HEARTBEAT", "", "- [ ] Check inbox/tasks", "- [ ] Review today memory note", "- [ ] Review open loops"].join(
        "\n"
      )
    },
    {
      relativePath: "STOCKS.md",
      content: [
        "# STOCKS",
        "",
        "- Common stocks/buffers: TODO",
        "- Track commonly used buffers and stock concentrations here."
      ].join("\n")
    },
    {
      relativePath: "memory.md",
      content: ["# Memory Index", "", "- Daily notes live in `memory/YYYY-MM-DD.md`.", "- Durable facts live in `memory/longterm_memory.md`."].join(
        "\n"
      )
    },
    {
      relativePath: "memory/longterm_memory.md",
      content: ["# Long-term Memory", "", "- Durable lab facts, preferences, and recurring decisions."].join("\n")
    },
    {
      relativePath: `memory/${today}.md`,
      content: [`# ${today}`, "", "- Session started."].join("\n")
    },
    {
      relativePath: `memory/${yesterday}.md`,
      content: [`# ${yesterday}`, "", "- Backfill notes as needed."].join("\n")
    },
    {
      relativePath: "raw/README.md",
      content: ["# raw/", "", "Store unmodified source data copies in this folder."].join("\n")
    }
  ];

  for (const file of files) {
    const targetPath = path.join(workspaceDir, file.relativePath);
    if (file.relativePath === "AGENTS.md") {
      writeFileIfMissing(targetPath, file.content, {
        replaceIf: (existing) => {
          const trimmed = existing.trim();
          return trimmed === "Hello World";
        }
      });
      continue;
    }
    writeFileIfMissing(targetPath, file.content);
  }
}

export function getUserAgentPaths(userId: number) {
  const userRootDir = path.join(AGENT_USERS_DIR, String(userId));
  const workspaceDir = path.join(userRootDir, "workspace");
  const sessionsDir = path.join(userRootDir, "sessions");
  const configDir = path.join(userRootDir, "config");
  const userSkillsDir = path.join(userRootDir, "skills");
  const runtimeDir = path.join(configDir, "runtime");
  const jobsDir = path.join(runtimeDir, "jobs");
  return {
    userRootDir,
    workspaceDir,
    sessionsDir,
    configDir,
    userSkillsDir,
    runtimeDir,
    jobsDir,
    settingsPath: path.join(configDir, "settings.json"),
    generatedSessionContextPath: path.join(configDir, "session-context.md")
  };
}

function getContainerName(userId: number) {
  const suffix = String(userId).replace(/[^0-9]/g, "");
  return `${AGENT_CONTAINER_PREFIX}${suffix}`;
}

function resolveWorkspacePath(workspaceDir: string, relativePath: string, allowRoot = true) {
  const raw = relativePath.trim();
  const normalized = raw ? raw.replace(/\\/g, "/") : ".";
  const absolute = path.resolve(workspaceDir, normalized);
  const isWorkspaceRoot = absolute === workspaceDir;
  if (!isWorkspaceRoot && !absolute.startsWith(`${workspaceDir}${path.sep}`)) {
    throw new Error("Invalid path: outside of sandbox workspace.");
  }
  if (!allowRoot && isWorkspaceRoot) {
    throw new Error("Operation is not allowed on workspace root.");
  }
  return absolute;
}

function parseJsonObject(raw: string): Record<string, unknown> {
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object") {
    throw new Error("JSON payload must be an object.");
  }
  return parsed as Record<string, unknown>;
}

function parseLastJsonObject(rawOutput: string): Record<string, unknown> {
  const text = rawOutput.trim();
  if (!text) {
    throw new Error("Agent runtime returned no output.");
  }
  const lines = text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .reverse();
  for (const line of lines) {
    if (!line.startsWith("{") || !line.endsWith("}")) continue;
    try {
      return parseJsonObject(line);
    } catch {
      // ignore non-json log line
    }
  }
  return parseJsonObject(text);
}

async function runCommand(command: string, args: string[], options: RunCommandOptions = {}): Promise<CommandResult> {
  return new Promise<CommandResult>((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: {
        ...process.env,
        ...(options.env ?? {})
      },
      stdio: ["pipe", "pipe", "pipe"]
    });

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let timedOut = false;

    let timeoutHandle: NodeJS.Timeout | null = null;
    if (options.timeoutMs && options.timeoutMs > 0) {
      timeoutHandle = setTimeout(() => {
        timedOut = true;
        child.kill("SIGKILL");
      }, options.timeoutMs);
    }

    child.stdout.on("data", (chunk: Buffer) => stdoutChunks.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderrChunks.push(chunk));

    child.on("error", (error) => {
      if (timeoutHandle) clearTimeout(timeoutHandle);
      reject(error);
    });

    child.on("close", (code) => {
      if (timeoutHandle) clearTimeout(timeoutHandle);
      const stdout = Buffer.concat(stdoutChunks).toString("utf-8");
      const stderr = Buffer.concat(stderrChunks).toString("utf-8");
      if (timedOut) {
        reject(new Error(`Command timed out after ${options.timeoutMs}ms: ${command} ${args.join(" ")}`));
        return;
      }
      resolve({ code: code ?? 0, stdout, stderr });
    });

    if (options.input) {
      child.stdin.write(options.input);
    }
    child.stdin.end();
  });
}

async function inspectContainer(containerName: string): Promise<DockerInspectContainer | null> {
  const result = await runCommand("docker", ["inspect", containerName], { timeoutMs: 20_000 });
  if (result.code !== 0) return null;
  const parsed = JSON.parse(result.stdout) as DockerInspectContainer[];
  if (!Array.isArray(parsed) || parsed.length === 0) return null;
  return parsed[0] ?? null;
}

export async function recycleAgentContainerForUser(db: Database, userId: number) {
  const containerName = getContainerName(userId);
  const inspect = await inspectContainer(containerName);
  if (!inspect) {
    return { recycled: false, containerName };
  }
  const removed = await runCommand("docker", ["rm", "-f", containerName], { timeoutMs: 30_000 });
  if (removed.code !== 0) {
    const message = (removed.stderr || removed.stdout || "").trim() || "Unknown Docker remove error.";
    throw new Error(`Failed to recycle agent container: ${message}`);
  }
  const now = new Date().toISOString();
  await db.run(
    "UPDATE agent_instances SET status = ?, container_id = NULL, updated_at = ? WHERE user_id = ?",
    "recycled",
    now,
    userId
  );
  return { recycled: true, containerName };
}

export async function resetAgentSessionStateForUser(db: Database, userId: number, conversationId?: number | null) {
  if (activeChatUsers.has(userId)) {
    throw new Error("Agent is currently handling another request. Please retry after it finishes.");
  }
  const { sessionsDir, sessionStartStatePath } = getAgentSessionStatePaths(userId, conversationId);
  clearDirectoryContents(sessionsDir);
  if (Number.isInteger(conversationId) && Number(conversationId) > 0) {
    fs.rmSync(sessionStartStatePath, { force: true });
  } else {
    const paths = getUserAgentPaths(userId);
    ensureDir(paths.configDir);
    for (const entry of fs.readdirSync(paths.configDir)) {
      if (/^session-bootstrap-state(?:\.conversation-\d+)?\.json$/i.test(entry)) {
        fs.rmSync(path.join(paths.configDir, entry), { force: true });
      }
    }
  }
  await writeAgentSettings(db, userId);
  return { cleared: true };
}

async function resolveDockerImageId(imageRef: string): Promise<string | null> {
  const result = await runCommand("docker", ["image", "inspect", "--format", "{{.Id}}", imageRef], {
    timeoutMs: 20_000
  });
  if (result.code !== 0) return null;
  const id = result.stdout.trim();
  return id || null;
}

function syncRuntimeAssetsForUser(paths: ReturnType<typeof getUserAgentPaths>) {
  if (!fs.existsSync(AGENT_RUNTIME_ASSETS_DIR)) {
    throw new Error(`Agent runtime assets not found: ${AGENT_RUNTIME_ASSETS_DIR}`);
  }
  ensureDir(paths.runtimeDir);
  const entries = fs.readdirSync(AGENT_RUNTIME_ASSETS_DIR, { withFileTypes: true });
  for (const entry of entries) {
    const source = path.join(AGENT_RUNTIME_ASSETS_DIR, entry.name);
    const target = path.join(paths.runtimeDir, entry.name);
    fs.cpSync(source, target, { recursive: true, force: true });
  }
  const runtimeNodeModulesLink = path.join(paths.runtimeDir, "node_modules");
  const sharedNodeModulesTarget = "/opt/benchos/runtime/node_modules";
  try {
    const stat = fs.lstatSync(runtimeNodeModulesLink);
    if (stat.isSymbolicLink()) {
      const existingTarget = fs.readlinkSync(runtimeNodeModulesLink);
      if (existingTarget === sharedNodeModulesTarget) {
        return;
      }
    }
    fs.rmSync(runtimeNodeModulesLink, { recursive: true, force: true });
  } catch {
    // no existing path
  }
  fs.symlinkSync(sharedNodeModulesTarget, runtimeNodeModulesLink, "dir");
}

function parseDotEnvFile(filePath: string) {
  const entries = new Map<string, string>();
  if (!fs.existsSync(filePath)) {
    return entries;
  }
  const raw = fs.readFileSync(filePath, "utf-8");
  const lines = raw.split(/\r?\n/);
  for (const lineRaw of lines) {
    let line = lineRaw.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("export ")) {
      line = line.slice("export ".length).trim();
    }
    const equalsIndex = line.indexOf("=");
    if (equalsIndex <= 0) continue;
    const key = line.slice(0, equalsIndex).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let value = line.slice(equalsIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    entries.set(key, value);
  }
  return entries;
}

function looksLikeSimpleAgentTask(prompt: string) {
  const normalized = prompt.trim().toLowerCase();
  if (!normalized) return true;
  if (normalized.startsWith("/new")) return true;
  if (normalized.length > 220) return false;
  if (/\b(skill|spec|architecture|implement|implementation|refactor|workflow|debug|investigate|design|generate)\b/.test(normalized)) {
    return false;
  }
  return /\b(status|list|show|read|open|check|clear|delete|remove|rename|move|mkdir|ls|pwd|help|what model|what skills|which skills)\b/.test(
    normalized
  );
}

function looksLikeDeepAgentTask(prompt: string) {
  const normalized = prompt.trim().toLowerCase();
  if (!normalized) return false;
  if (normalized.length > 800) return true;
  return (
    /\b(skill(\.md)?|agent skill|shared skill|create skill|generate skill|update skill|skill generation)\b/.test(normalized) ||
    /\b(implementation plan|design a system|architecture|refactor|migrate|multi-step|full documentation|specification)\b/.test(normalized)
  );
}

function selectAgentModelRoute(prompt: string): AgentModelRoute {
  if (looksLikeDeepAgentTask(prompt)) {
    return {
      tier: "deep",
      modelName: AGENT_MODEL_DEEP || AGENT_MODEL_STANDARD,
      thinkingLevel: AGENT_THINKING_DEEP,
      reason: "complex_planning_or_skill_authoring"
    };
  }
  if (looksLikeSimpleAgentTask(prompt)) {
    return {
      tier: "fast",
      modelName: AGENT_MODEL_FAST || AGENT_MODEL_STANDARD,
      thinkingLevel: AGENT_THINKING_FAST,
      reason: "short_administrative_request"
    };
  }
  return {
    tier: "standard",
    modelName: AGENT_MODEL_STANDARD,
    thinkingLevel: AGENT_THINKING_STANDARD,
    reason: "default_general_chat"
  };
}

function looksLikeContextWindowError(message: string) {
  return /\b(context window|maximum context length|too many tokens|input exceeds the context window)\b/i.test(message);
}

function getAgentSessionScopeLabel(conversationId?: number | null) {
  if (!Number.isInteger(conversationId) || Number(conversationId) <= 0) {
    return null;
  }
  return `conversation-${Number(conversationId)}`;
}

function getAgentSessionStatePaths(userId: number, conversationId?: number | null) {
  const paths = getUserAgentPaths(userId);
  const scopeLabel = getAgentSessionScopeLabel(conversationId);
  return {
    sessionsDir: scopeLabel ? path.join(paths.sessionsDir, scopeLabel) : paths.sessionsDir,
    sessionStartStatePath: scopeLabel
      ? path.join(paths.configDir, `session-bootstrap-state.${scopeLabel}.json`)
      : path.join(paths.configDir, "session-bootstrap-state.json")
  };
}

function getAgentSessionContainerEnv(conversationId?: number | null) {
  const scopeLabel = getAgentSessionScopeLabel(conversationId);
  return {
    sessionDir: scopeLabel ? `/home/agent/.pi/agent/sessions/${scopeLabel}` : "/home/agent/.pi/agent/sessions",
    sessionBootstrapStatePath: scopeLabel
      ? `/home/agent/.pi/agent/session-bootstrap-state.${scopeLabel}.json`
      : "/home/agent/.pi/agent/session-bootstrap-state.json"
  };
}

function clearDirectoryContents(dirPath: string) {
  ensureDir(dirPath);
  for (const entry of fs.readdirSync(dirPath)) {
    fs.rmSync(path.join(dirPath, entry), { recursive: true, force: true });
  }
}

function parseJsonLines(rawOutput: string, onObject: (payload: Record<string, unknown>) => void) {
  for (const line of rawOutput.split(/\n+/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) continue;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === "object") {
        onObject(parsed as Record<string, unknown>);
      }
    } catch {
      // ignore non-JSON log lines
    }
  }
}

function buildProviderEnvVars() {
  const env: Array<[string, string]> = [];
  const dotEnv = parseDotEnvFile(path.join(process.cwd(), ".env"));
  const dotEnvLocal = parseDotEnvFile(path.join(process.cwd(), ".env.local"));
  for (const key of PROVIDER_ENV_PASSTHROUGH) {
    const valueFromProcess = (process.env[key] ?? "").trim();
    const valueFromFiles = (dotEnvLocal.get(key) ?? dotEnv.get(key) ?? "").trim();
    const value = valueFromProcess || valueFromFiles;
    if (value) {
      env.push([key, value]);
    }
  }
  return env;
}

function validateSkillRelativePath(relativePath: string) {
  const normalized = relativePath.replace(/\\/g, "/").replace(/^\/+/, "").trim();
  if (!normalized) {
    throw new Error("Skill relative path cannot be empty.");
  }
  if (normalized.includes("..")) {
    throw new Error("Skill relative path cannot contain '..'.");
  }
  return normalized;
}

function slugifySkillName(name: string) {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!slug) {
    throw new Error("Skill name must contain alphanumeric characters.");
  }
  return slug;
}

function ensureTrailingNewline(value: string) {
  return value.endsWith("\n") ? value : `${value}\n`;
}

function extractSkillFrontmatter(content: string) {
  const normalized = normalizeLineBreaks(content);
  if (!normalized.startsWith("---\n")) {
    return { attributes: {} as Record<string, string>, body: normalized };
  }
  const endIndex = normalized.indexOf("\n---\n", 4);
  if (endIndex < 0) {
    return { attributes: {} as Record<string, string>, body: normalized };
  }
  const rawFrontmatter = normalized.slice(4, endIndex);
  const body = normalized.slice(endIndex + 5);
  const attributes: Record<string, string> = {};
  for (const line of rawFrontmatter.split("\n")) {
    const separatorIndex = line.indexOf(":");
    if (separatorIndex <= 0) continue;
    const key = line.slice(0, separatorIndex).trim().toLowerCase();
    const value = line
      .slice(separatorIndex + 1)
      .trim()
      .replace(/^['"]|['"]$/g, "");
    if (key) {
      attributes[key] = value;
    }
  }
  return { attributes, body };
}

function buildSkillMarkdown(name: string, description: string, contentMd?: string) {
  const normalizedInput = normalizeLineBreaks(contentMd ?? "");
  const extracted = extractSkillFrontmatter(normalizedInput);
  const body = extracted.body.trim()
    ? extracted.body.trim()
    : [`# ${name}`, "", description, "", "## Instructions", "", "- Add concrete steps for this skill."].join("\n");
  return ensureTrailingNewline(
    ["---", `name: ${name}`, `description: ${description}`, "---", "", body].join("\n")
  );
}

function readSkillMetadataFromContent(content: string, fallbackName: string) {
  const normalized = normalizeLineBreaks(content);
  const extracted = extractSkillFrontmatter(normalized);
  const bodyLines = extracted.body.split("\n").map((line) => line.trim());
  const heading = bodyLines.find((line) => line.startsWith("# "))?.replace(/^#\s+/, "").trim() ?? "";
  const descriptionLine =
    bodyLines.find((line) => line && !line.startsWith("#") && !line.startsWith("- ") && !line.startsWith("* ")) ?? "";
  const name = extracted.attributes.name?.trim() || heading || fallbackName;
  const description = extracted.attributes.description?.trim() || descriptionLine || "User-defined BenchOS skill.";
  return {
    name,
    description,
    contentMd: normalized
  };
}

function validateSkillContent(input: { name: string; description: string; relativePath: string; contentMd: string }) {
  const issues: AgentSkillValidationIssue[] = [];
  const name = input.name.trim();
  const description = input.description.trim();
  const relativePath = validateSkillRelativePath(input.relativePath);
  const contentMd = normalizeLineBreaks(input.contentMd);
  const byteLength = Buffer.byteLength(contentMd, "utf-8");

  if (!name) {
    issues.push({ level: "error", message: "Skill name is required." });
  }
  if (!description) {
    issues.push({ level: "error", message: "Skill description is required." });
  }
  if (byteLength > SKILL_MAX_CONTENT_BYTES) {
    issues.push({
      level: "error",
      message: `Skill content exceeds the ${SKILL_MAX_CONTENT_BYTES} byte limit.`
    });
  }

  const extracted = extractSkillFrontmatter(contentMd);
  if (!extracted.attributes.name || !extracted.attributes.description) {
    issues.push({
      level: "warning",
      message: "Skill content should include frontmatter with name and description. BenchOS will normalize it on save."
    });
  }

  for (const entry of SKILL_FORBIDDEN_ERROR_PATTERNS) {
    if (entry.pattern.test(contentMd)) {
      issues.push({ level: "error", message: entry.message });
    }
  }

  for (const entry of SKILL_FORBIDDEN_WARNING_PATTERNS) {
    if (entry.pattern.test(contentMd)) {
      issues.push({ level: "warning", message: entry.message });
    }
  }

  if (!relativePath || relativePath.startsWith(".")) {
    issues.push({ level: "error", message: "Skill relative path must resolve to a visible directory." });
  }

  return {
    ok: issues.every((issue) => issue.level !== "error"),
    issues
  } satisfies AgentSkillValidationReport;
}

function assertValidSkill(report: AgentSkillValidationReport) {
  const errors = report.issues.filter((issue) => issue.level === "error");
  if (errors.length === 0) return;
  throw new Error(errors.map((issue) => issue.message).join(" "));
}

function resolveUserSkillDirectory(userId: number, relativePath: string, allowRoot = false) {
  const paths = getUserAgentPaths(userId);
  ensureDir(paths.userSkillsDir);
  const normalized = validateSkillRelativePath(relativePath || ".");
  if (!allowRoot && normalized === ".") {
    throw new Error("Skill path is required.");
  }
  const resolved = path.resolve(paths.userSkillsDir, normalized === "." ? "" : normalized);
  if (resolved !== paths.userSkillsDir && !resolved.startsWith(`${paths.userSkillsDir}${path.sep}`)) {
    throw new Error("Invalid skill path.");
  }
  return { rootDir: paths.userSkillsDir, skillDir: resolved, relativePath: normalized === "." ? "." : normalized };
}

function resolveSharedSkillDirectory(relativePath: string) {
  ensureDir(AGENT_SHARED_SKILLS_DIR);
  const normalized = validateSkillRelativePath(relativePath);
  const resolved = path.resolve(AGENT_SHARED_SKILLS_DIR, normalized);
  if (resolved !== AGENT_SHARED_SKILLS_DIR && !resolved.startsWith(`${AGENT_SHARED_SKILLS_DIR}${path.sep}`)) {
    throw new Error("Invalid shared skill path.");
  }
  return { rootDir: AGENT_SHARED_SKILLS_DIR, skillDir: resolved, relativePath: normalized };
}

type SkillDirectoryEntry = {
  relativePath: string;
  filePath: string;
  createdAt: string | null;
  updatedAt: string | null;
};

type AgentModelRoute = {
  tier: "fast" | "standard" | "deep";
  modelName: string;
  thinkingLevel: AgentThinkingLevel;
  reason: string;
};

function collectSkillDirectoryEntries(rootDir: string): SkillDirectoryEntry[] {
  ensureDir(rootDir);
  const entries: SkillDirectoryEntry[] = [];
  const stack = [rootDir];
  while (stack.length > 0) {
    const current = stack.pop()!;
    const dirEntries = fs.readdirSync(current, { withFileTypes: true });
    let matchedSkillFile = false;
    for (const entry of dirEntries) {
      if (entry.name.startsWith(".")) continue;
      const absolutePath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(absolutePath);
        continue;
      }
      if (entry.isFile() && entry.name === SKILL_FILE_NAME) {
        const dirStat = fs.statSync(current);
        const relativePath = path.relative(rootDir, current).replace(/\\/g, "/") || ".";
        entries.push({
          relativePath,
          filePath: absolutePath,
          createdAt: dirStat.birthtime ? dirStat.birthtime.toISOString() : null,
          updatedAt: dirStat.mtime ? dirStat.mtime.toISOString() : null
        });
        matchedSkillFile = true;
        break;
      }
    }
    if (matchedSkillFile) {
      continue;
    }
  }
  return entries.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
}

function readSkillFileAtPath(filePath: string, fallbackName: string) {
  const contentMd = fs.readFileSync(filePath, "utf-8");
  return readSkillMetadataFromContent(contentMd, fallbackName);
}

function skillMountPath(basePath: string, relativePath: string) {
  const normalized = relativePath.replace(/\\/g, "/");
  return normalized && normalized !== "." ? path.posix.join(basePath, normalized) : basePath;
}

function sharedSkillExists(relativePath: string) {
  try {
    const { skillDir } = resolveSharedSkillDirectory(relativePath);
    return fs.existsSync(path.join(skillDir, SKILL_FILE_NAME));
  } catch {
    return false;
  }
}

async function fetchLatestShareRequestRowsForUser(db: Database, userId: number) {
  const rows = await db.all<
    Array<{
      id: number;
      relative_path: string;
      status: "pending" | "approved" | "rejected";
      updated_at: string;
    }>
  >(
    `SELECT id, relative_path, status, updated_at
     FROM agent_skill_share_requests
     WHERE requesting_user_id = ?
     ORDER BY updated_at DESC, id DESC`,
    userId
  );
  const requests = new Map<string, { id: number; status: "pending" | "approved" | "rejected" }>();
  for (const row of rows) {
    if (!requests.has(row.relative_path)) {
      requests.set(row.relative_path, { id: row.id, status: row.status });
    }
  }
  return requests;
}

async function fetchSkillRowsForUser(db: Database, userId: number) {
  const rows = await db.all<AgentSharedSkillRow[]>(
    `SELECT
       s.name,
       s.description,
       s.relative_path,
       s.source,
       s.version,
       s.enabled,
       o.enabled AS override_enabled,
       s.created_at,
       s.updated_at
     FROM agent_shared_skills s
     LEFT JOIN agent_user_skill_overrides o
       ON o.user_id = ? AND o.skill_name = s.name
     ORDER BY s.name ASC`,
    userId
  );
  return rows;
}

async function listPersistedSharedSkillsForUser(db: Database, userId: number): Promise<AgentSkillSummary[]> {
  await ensureBuiltInSharedSkills(db);
  const rows = await fetchSkillRowsForUser(db, userId);
  return rows
    .map(mapSharedSkillRowToSummary)
    .filter((skill) => sharedSkillExists(skill.relativePath))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function mapSharedSkillRowToSummary(row: AgentSharedSkillRow): AgentSkillSummary {
  const baseEnabled = Boolean(row.enabled);
  const hasOverride = row.override_enabled === 0 || row.override_enabled === 1;
  const userOverride = hasOverride ? Boolean(row.override_enabled) : null;
  const isRequired = getRequiredSharedSkillNames().has(row.name);
  const effectiveEnabled = isRequired ? true : userOverride == null ? baseEnabled : userOverride;
  return {
    scope: "shared",
    name: row.name,
    description: row.description,
    contentMd: "",
    relativePath: row.relative_path,
    source: row.source,
    version: row.version,
    baseEnabled,
    effectiveEnabled,
    userOverride,
    editable: false,
    validation: { ok: true, issues: [] },
    shareRequestStatus: "none",
    shareRequestId: null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

async function listUserSkillsForUser(db: Database, userId: number): Promise<AgentSkillSummary[]> {
  const paths = getUserAgentPaths(userId);
  ensureDir(paths.userSkillsDir);
  const shareRequests = await fetchLatestShareRequestRowsForUser(db, userId);
  return collectSkillDirectoryEntries(paths.userSkillsDir).map((entry) => {
    const fallbackName = path.basename(entry.relativePath === "." ? "skill" : entry.relativePath);
    const fileData = readSkillFileAtPath(entry.filePath, fallbackName);
    const validation = validateSkillContent({
      name: fileData.name,
      description: fileData.description,
      relativePath: entry.relativePath,
      contentMd: fileData.contentMd
    });
    const shareState = shareRequests.get(entry.relativePath) ?? null;
    return {
      scope: "user" as const,
      name: fileData.name,
      description: fileData.description,
      contentMd: fileData.contentMd,
      relativePath: entry.relativePath,
      source: `user:${userId}`,
      version: null,
      baseEnabled: true,
      effectiveEnabled: true,
      userOverride: null,
      editable: true,
      validation,
      shareRequestStatus: shareState?.status ?? "none",
      shareRequestId: shareState?.id ?? null,
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt
    };
  });
}

function buildGeneratedSessionContext(sharedSkills: AgentSkillSummary[], userSkills: AgentSkillSummary[]) {
  const lines = [
    "# BenchOS Session Context",
    "",
    "Treat this inventory as the source of truth for persisted skills in this sandbox.",
    "Only skills saved on disk survive `/new` or any other fresh session.",
    "If a skill was drafted only in chat and no `SKILL.md` was written, it is not available now.",
    "",
    'To inspect the live inventory from inside the sandbox, call `labbook_cli` with `{"args":["skills","list"]}`.',
    "",
    "## Shared Skills"
  ];

  if (sharedSkills.length === 0) {
    lines.push("- None.");
  } else {
    for (const skill of sharedSkills) {
      lines.push(`- \`${skill.name}\` (${skillMountPath(AGENT_SHARED_SKILLS_CONTAINER_PATH, skill.relativePath)}): ${skill.description}`);
    }
  }

  lines.push("", "## User Skills");
  if (userSkills.length === 0) {
    lines.push(
      "- None saved yet. Persist new skills with `benchos-cli skills create ...` or by writing `SKILL.md` files under `/home/agent/.pi/agent/skills/<skill-dir>/`."
    );
  } else {
    for (const skill of userSkills) {
      lines.push(`- \`${skill.name}\` (${skillMountPath("/home/agent/.pi/agent/skills", skill.relativePath)}): ${skill.description}`);
    }
  }

  return `${lines.join("\n")}\n`;
}

async function writeAgentSettings(db: Database, userId: number) {
  await ensureBuiltInSharedSkills(db);
  await ensureBuiltInCapabilityPacks(db);
  await ensureBuiltInWebAllowlist(db);
  const paths = getUserAgentPaths(userId);
  ensureDir(paths.configDir);
  ensureDir(paths.sessionsDir);
  ensureDir(paths.userSkillsDir);
  ensureDir(paths.workspaceDir);

  const sharedSkills = await listPersistedSharedSkillsForUser(db, userId);
  const enabledSharedSkillPaths = sharedSkills
    .filter((skill) => skill.effectiveEnabled)
    .map((skill) => skillMountPath(AGENT_SHARED_SKILLS_CONTAINER_PATH, skill.relativePath));

  const requiredSharedSkillNames = getRequiredSharedSkillNames();
  const requiredSharedSkillPaths = getBuiltInSharedSkills()
    .filter((skill) => requiredSharedSkillNames.has(skill.name))
    .map((skill) => skillMountPath(AGENT_SHARED_SKILLS_CONTAINER_PATH, skill.relativePath));

  const mergedSkills = Array.from(
    new Set([...enabledSharedSkillPaths, ...requiredSharedSkillPaths, "/home/agent/.pi/agent/skills"])
  );

  const settings = {
    enableSkillCommands: true,
    skills: mergedSkills
  };

  fs.writeFileSync(paths.settingsPath, `${JSON.stringify(settings, null, 2)}\n`, "utf-8");

  const userSkills = await listUserSkillsForUser(db, userId);
  fs.writeFileSync(
    paths.generatedSessionContextPath,
    buildGeneratedSessionContext(sharedSkills, userSkills),
    "utf-8"
  );
}

async function refreshExistingAgentUserSettings(db: Database, seedUserIds: number[] = []) {
  const rows = await db.all<Array<{ user_id: number }>>("SELECT DISTINCT user_id FROM agent_instances");
  const userIds = new Set<number>(seedUserIds.filter((id) => Number.isFinite(id) && id > 0));
  for (const row of rows) {
    userIds.add(row.user_id);
  }
  for (const userId of userIds) {
    await writeAgentSettings(db, userId);
  }
}

async function upsertAgentInstance(
  db: Database,
  userId: number,
  containerName: string,
  containerId: string | null,
  status: string,
  paths: ReturnType<typeof getUserAgentPaths>
) {
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO agent_instances
       (user_id, container_name, container_id, image, status, workspace_path, sessions_path, skills_path, last_seen_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       container_name = excluded.container_name,
       container_id = excluded.container_id,
       image = excluded.image,
       status = excluded.status,
       workspace_path = excluded.workspace_path,
       sessions_path = excluded.sessions_path,
       skills_path = excluded.skills_path,
       last_seen_at = excluded.last_seen_at,
       updated_at = excluded.updated_at`,
    userId,
    containerName,
    containerId,
    AGENT_DOCKER_IMAGE,
    status,
    paths.workspaceDir,
    paths.sessionsDir,
    paths.userSkillsDir,
    now,
    now,
    now
  );
}

export async function ensureAgentEnvironment(db: Database, user: AgentAuthUser) {
  ensureDir(AGENT_DATA_DIR);
  ensureDir(AGENT_USERS_DIR);
  ensureDir(AGENT_SHARED_SKILLS_DIR);

  const paths = getUserAgentPaths(user.id);
  ensureDir(paths.userRootDir);
  ensureDir(paths.workspaceDir);
  ensureDir(paths.sessionsDir);
  ensureDir(paths.configDir);
  ensureDir(paths.userSkillsDir);
  ensureDir(paths.runtimeDir);
  ensureDir(paths.jobsDir);
  bootstrapWorkspace(user, paths.workspaceDir);
  syncRuntimeAssetsForUser(paths);

  await writeAgentSettings(db, user.id);
  await ensureBuiltInCapabilityInstalls(db, user.id);

  const containerName = getContainerName(user.id);
  let inspect = await inspectContainer(containerName);
  const desiredImageId = await resolveDockerImageId(AGENT_DOCKER_IMAGE);

  if (inspect) {
    const existingImageRef = (inspect.Config?.Image ?? "").trim();
    const existingImageId = (inspect.Image ?? "").trim();
    const imageRefMismatch = existingImageRef.length > 0 && existingImageRef !== AGENT_DOCKER_IMAGE;
    const imageIdMismatch =
      desiredImageId != null && existingImageId.length > 0 && desiredImageId !== existingImageId;
    const mountDestinations = new Set((inspect.Mounts ?? []).map((mount) => mount.Destination ?? "").filter(Boolean));
    const requiredMountsPresent =
      mountDestinations.has("/workspace") &&
      mountDestinations.has("/home/agent/.pi/agent/sessions") &&
      mountDestinations.has("/home/agent/.pi/agent") &&
      mountDestinations.has("/home/agent/.pi/agent/skills") &&
      mountDestinations.has(AGENT_SHARED_SKILLS_RUNTIME_PATH) &&
      mountDestinations.has(AGENT_SHARED_SKILLS_CONTAINER_PATH);

    if (imageRefMismatch || imageIdMismatch || !requiredMountsPresent) {
      const removed = await runCommand("docker", ["rm", "-f", containerName], { timeoutMs: 30_000 });
      if (removed.code !== 0) {
        const message = (removed.stderr || removed.stdout || "").trim() || "Unknown Docker remove error.";
        throw new Error(`Failed to recreate outdated agent container: ${message}`);
      }
      inspect = null;
    }
  }

  if (!inspect) {
    const runArgs = [
      "run",
      "-d",
      "--name",
      containerName,
      "--restart",
      "unless-stopped",
      "--read-only",
      "--cap-drop",
      "ALL",
      "--security-opt",
      "no-new-privileges",
      "--tmpfs",
      "/tmp:rw,noexec,nosuid,size=128m",
      "--tmpfs",
      "/run:rw,noexec,nosuid,size=32m",
      "--pids-limit",
      AGENT_PIDS_LIMIT,
      "--memory",
      AGENT_MEMORY_LIMIT,
      "--cpus",
      AGENT_CPUS,
      "--network",
      AGENT_NETWORK,
      "-v",
      `${paths.workspaceDir}:/workspace`,
      "-v",
      `${paths.sessionsDir}:/home/agent/.pi/agent/sessions`,
      "-v",
      `${paths.configDir}:/home/agent/.pi/agent`,
      "-v",
      `${paths.userSkillsDir}:/home/agent/.pi/agent/skills`,
      "-v",
      `${AGENT_SHARED_SKILLS_DIR}:${AGENT_SHARED_SKILLS_RUNTIME_PATH}:ro`,
      "-v",
      `${AGENT_SHARED_SKILLS_DIR}:${AGENT_SHARED_SKILLS_CONTAINER_PATH}:ro`,
      "-e",
      `BENCHOS_AGENT_CLI_PATH=${AGENT_CLI_PATH_IN_CONTAINER}`,
      "-e",
      `BENCHOS_AGENT_LABBOOK_API_BASE_URL=${getAgentLabbookApiBaseUrl()}`
    ];

    for (const [key, value] of buildProviderEnvVars()) {
      runArgs.push("-e", `${key}=${value}`);
    }

    runArgs.push(AGENT_DOCKER_IMAGE, "sleep", "infinity");

    const created = await runCommand("docker", runArgs, { timeoutMs: 120_000 });
    if (created.code !== 0) {
      const message = (created.stderr || created.stdout || "").trim() || "Unknown Docker error.";
      throw new Error(`Failed to create agent container: ${message}`);
    }

    inspect = await inspectContainer(containerName);
  } else if (!inspect.State?.Running) {
    const started = await runCommand("docker", ["start", containerName], { timeoutMs: 30_000 });
    if (started.code !== 0) {
      const message = (started.stderr || started.stdout || "").trim() || "Unknown Docker start error.";
      throw new Error(`Failed to start agent container: ${message}`);
    }
    inspect = await inspectContainer(containerName);
  }

  const running = Boolean(inspect?.State?.Running);
  const containerId = inspect?.Id ?? null;
  await upsertAgentInstance(db, user.id, containerName, containerId, running ? "running" : "stopped", paths);

  return {
    paths,
    containerName,
    containerId,
    running
  };
}

export async function runAgentChatTurn(
  db: Database,
  user: AgentAuthUser,
  prompt: string,
  options?: {
    messages?: Array<{ role: string; content: string }>;
    agentToken?: string;
    resetSession?: boolean;
    conversationId?: number | null;
  }
): Promise<AgentChatTurnResult> {
  const trimmedPrompt = prompt.trim();
  if (!trimmedPrompt) {
    throw new Error("Prompt cannot be empty.");
  }
  if (activeChatUsers.has(user.id)) {
    throw new Error("Agent is currently handling another request. Please retry in a few seconds.");
  }

  activeChatUsers.add(user.id);
  const startedAt = new Date().toISOString();
  let runId: number | null = null;
  try {
    const runInsert = await db.run(
      `INSERT INTO agent_chat_runs (user_id, prompt_chars, response_chars, status, started_at)
       VALUES (?, ?, 0, 'running', ?)`,
      user.id,
      trimmedPrompt.length,
      startedAt
    );
    runId = Number(runInsert.lastID ?? 0) || null;
    const attempt = async (resetSession: boolean) => {
      const modelRoute = selectAgentModelRoute(trimmedPrompt);
      const envInfo = await ensureAgentEnvironment(db, user);
      const sessionEnv = getAgentSessionContainerEnv(options?.conversationId);
      const payload = {
        prompt: trimmedPrompt,
        resetSession,
        context: {
          userId: user.id,
          userEmail: user.email,
          userName: user.name
        }
      };

      const execArgs = [
        "exec",
        "-i",
        "-e",
        `BENCHOS_AGENT_USER_ID=${user.id}`,
        "-e",
        `BENCHOS_AGENT_USER_EMAIL=${user.email}`,
        "-e",
        `BENCHOS_AGENT_USER_NAME=${user.name}`,
        "-e",
        `BENCHOS_AGENT_CLI_PATH=${AGENT_CLI_PATH_IN_CONTAINER}`,
        "-e",
        `BENCHOS_AGENT_LABBOOK_API_BASE_URL=${getAgentLabbookApiBaseUrl()}`,
        "-e",
        `BENCHOS_AGENT_MODEL=${modelRoute.modelName}`,
        "-e",
        `BENCHOS_AGENT_THINKING=${modelRoute.thinkingLevel}`,
        "-e",
        `BENCHOS_AGENT_MODEL_TIER=${modelRoute.tier}`,
        "-e",
        "BENCHOS_AGENT_ENFORCE_CLI_ONLY=1",
        "-e",
        `BENCHOS_AGENT_SESSION_DIR=${sessionEnv.sessionDir}`,
        "-e",
        `BENCHOS_AGENT_SESSION_BOOTSTRAP_STATE_PATH=${sessionEnv.sessionBootstrapStatePath}`
      ];

      if (options?.agentToken && options.agentToken.trim()) {
        execArgs.push("-e", `BENCHOS_AGENT_TOKEN=${options.agentToken.trim()}`);
      }
      for (const [key, value] of buildProviderEnvVars()) {
        execArgs.push("-e", `${key}=${value}`);
      }

      execArgs.push(envInfo.containerName, "node", AGENT_RUNTIME_SCRIPT_PATH);

      const turnResult = await runCommand("docker", execArgs, {
        timeoutMs: AGENT_TURN_TIMEOUT_MS,
        input: JSON.stringify(payload)
      });
      if (turnResult.code !== 0) {
        const stderr = (turnResult.stderr || turnResult.stdout || "").trim();
        throw new Error(stderr || "Agent runtime failed.");
      }
      const parsed = parseLastJsonObject(turnResult.stdout);
      return {
        parsed,
        modelRoute
      };
    };

    let attemptedReset = Boolean(options?.resetSession);
    let parsed: Record<string, unknown>;
    let modelRoute: AgentModelRoute;
    try {
      ({ parsed, modelRoute } = await attempt(attemptedReset));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (attemptedReset || !looksLikeContextWindowError(message)) {
        throw error;
      }
      attemptedReset = true;
      ({ parsed, modelRoute } = await attempt(true));
    }

    const contentValue = parsed.content;
    const content = typeof contentValue === "string" ? contentValue.trim() : "";
    if (!content) {
      throw new Error("Agent runtime returned an empty response.");
    }

    const model = typeof parsed.model === "string" ? parsed.model : undefined;
    const modelTier =
      typeof parsed.modelTier === "string" ? parsed.modelTier : modelRoute.tier;
    const sessionId = typeof parsed.sessionId === "string" ? parsed.sessionId : undefined;

    const now = new Date().toISOString();
    if (runId != null) {
      await db.run(
        `UPDATE agent_chat_runs
         SET response_chars = ?, status = 'completed', finished_at = ?
         WHERE id = ?`,
        content.length,
        now,
        runId
      );
    }
    await db.run(
      "UPDATE agent_instances SET status = ?, last_seen_at = ?, updated_at = ? WHERE user_id = ?",
      "running",
      now,
      now,
      user.id
    );

    return {
      content,
      model,
      modelTier,
      sessionId,
      raw: parsed
    };
  } catch (error) {
    if (runId != null) {
      const now = new Date().toISOString();
      const message = error instanceof Error ? error.message : String(error);
      await db.run(
        `UPDATE agent_chat_runs
         SET status = 'failed', error = ?, finished_at = ?
         WHERE id = ?`,
        message,
        now,
        runId
      );
      await db.run(
        "UPDATE agent_instances SET status = ?, updated_at = ? WHERE user_id = ?",
        "error",
        now,
        user.id
      );
    }
    throw error;
  } finally {
    activeChatUsers.delete(user.id);
  }
}

export async function streamAgentChatTurn(
  db: Database,
  user: AgentAuthUser,
  prompt: string,
  options?: {
    messages?: Array<{ role: string; content: string }>;
    agentToken?: string;
    onEvent?: (event: AgentChatStreamEvent) => void;
    conversationId?: number | null;
    signal?: AbortSignal;
  }
): Promise<AgentChatTurnResult> {
  const trimmedPrompt = prompt.trim();
  if (!trimmedPrompt) {
    throw new Error("Prompt cannot be empty.");
  }
  if (activeChatUsers.has(user.id)) {
    throw new Error("Agent is currently handling another request. Please retry in a few seconds.");
  }
  if (options?.signal?.aborted) {
    throw new Error("Chat request stopped.");
  }

  activeChatUsers.add(user.id);
  const startedAt = new Date().toISOString();
  let runId: number | null = null;
  try {
    const runInsert = await db.run(
      `INSERT INTO agent_chat_runs (user_id, prompt_chars, response_chars, status, started_at)
       VALUES (?, ?, 0, 'running', ?)`,
      user.id,
      trimmedPrompt.length,
      startedAt
    );
    runId = Number(runInsert.lastID ?? 0) || null;

    const modelRoute = selectAgentModelRoute(trimmedPrompt);
    const envInfo = await ensureAgentEnvironment(db, user);
    const sessionEnv = getAgentSessionContainerEnv(options?.conversationId);
    const payload = {
      prompt: trimmedPrompt,
      context: {
        userId: user.id,
        userEmail: user.email,
        userName: user.name
      }
    };

    const execArgs = [
      "exec",
      "-i",
      "-e",
      `BENCHOS_AGENT_USER_ID=${user.id}`,
      "-e",
      `BENCHOS_AGENT_USER_EMAIL=${user.email}`,
      "-e",
      `BENCHOS_AGENT_USER_NAME=${user.name}`,
      "-e",
      `BENCHOS_AGENT_CLI_PATH=${AGENT_CLI_PATH_IN_CONTAINER}`,
      "-e",
      `BENCHOS_AGENT_LABBOOK_API_BASE_URL=${getAgentLabbookApiBaseUrl()}`,
      "-e",
      `BENCHOS_AGENT_MODEL=${modelRoute.modelName}`,
      "-e",
      `BENCHOS_AGENT_THINKING=${modelRoute.thinkingLevel}`,
      "-e",
      `BENCHOS_AGENT_MODEL_TIER=${modelRoute.tier}`,
      "-e",
      "BENCHOS_AGENT_ENFORCE_CLI_ONLY=1",
      "-e",
      `BENCHOS_AGENT_SESSION_DIR=${sessionEnv.sessionDir}`,
      "-e",
      `BENCHOS_AGENT_SESSION_BOOTSTRAP_STATE_PATH=${sessionEnv.sessionBootstrapStatePath}`
    ];

    if (options?.agentToken && options.agentToken.trim()) {
      execArgs.push("-e", `BENCHOS_AGENT_TOKEN=${options.agentToken.trim()}`);
    }
    for (const [key, value] of buildProviderEnvVars()) {
      execArgs.push("-e", `${key}=${value}`);
    }
    execArgs.push(envInfo.containerName, "node", AGENT_RUNTIME_SCRIPT_PATH);

    const child = spawn("docker", execArgs, {
      stdio: ["pipe", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    let lineBuffer = "";
    let finalParsed: Record<string, unknown> | null = null;
    let aborted = false;
    let abortKillTimeout: NodeJS.Timeout | null = null;

    const timeoutHandle = setTimeout(() => {
      child.kill("SIGKILL");
    }, AGENT_TURN_TIMEOUT_MS);
    const abortChild = () => {
      aborted = true;
      child.kill("SIGTERM");
      abortKillTimeout = setTimeout(() => {
        child.kill("SIGKILL");
      }, 1500);
    };
    options?.signal?.addEventListener("abort", abortChild, { once: true });
    if (options?.signal?.aborted) {
      abortChild();
    }

    child.stdin.end(JSON.stringify(payload));

    child.stdout.on("data", (chunk) => {
      const text = chunk.toString("utf-8");
      stdout += text;
      lineBuffer += text;
      const lines = lineBuffer.split("\n");
      lineBuffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) continue;
        try {
          const parsed = JSON.parse(trimmed) as Record<string, unknown>;
          if (parsed.type === "delta" && typeof parsed.delta === "string") {
            options?.onEvent?.({ type: "delta", delta: parsed.delta });
          }
          if (parsed.type === "result" || typeof parsed.content === "string") {
            finalParsed = parsed;
          }
        } catch {
          // ignore malformed incremental lines
        }
      }
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf-8");
    });

    const exitCode = await new Promise<number>((resolve, reject) => {
      child.on("error", reject);
      child.on("close", (code) => resolve(code ?? 1));
    });
    clearTimeout(timeoutHandle);
    if (abortKillTimeout) {
      clearTimeout(abortKillTimeout);
    }
    options?.signal?.removeEventListener("abort", abortChild);

    if (aborted || options?.signal?.aborted) {
      throw new Error("Chat request stopped.");
    }

    if (lineBuffer.trim()) {
      parseJsonLines(lineBuffer, (payloadLine) => {
        if (payloadLine.type === "delta" && typeof payloadLine.delta === "string") {
          options?.onEvent?.({ type: "delta", delta: payloadLine.delta });
        }
        if (payloadLine.type === "result" || typeof payloadLine.content === "string") {
          finalParsed = payloadLine;
        }
      });
    }

    if (exitCode !== 0) {
      const message = (stderr || stdout || "").trim() || "Agent runtime failed.";
      throw new Error(message);
    }

    const parsed = finalParsed ?? parseLastJsonObject(stdout);
    const content = typeof parsed.content === "string" ? parsed.content.trim() : "";
    if (!content) {
      throw new Error("Agent runtime returned an empty response.");
    }

    const model = typeof parsed.model === "string" ? parsed.model : undefined;
    const modelTier =
      typeof parsed.modelTier === "string" ? parsed.modelTier : modelRoute.tier;
    const sessionId = typeof parsed.sessionId === "string" ? parsed.sessionId : undefined;
    const now = new Date().toISOString();
    if (runId != null) {
      await db.run(
        `UPDATE agent_chat_runs
         SET response_chars = ?, status = 'completed', finished_at = ?
         WHERE id = ?`,
        content.length,
        now,
        runId
      );
    }
    await db.run(
      "UPDATE agent_instances SET status = ?, last_seen_at = ?, updated_at = ? WHERE user_id = ?",
      "running",
      now,
      now,
      user.id
    );

    const contextTracker = {
      model,
      modelTier,
      sessionId,
      cliPath: typeof parsed.cliPath === "string" ? parsed.cliPath : null,
      enforcedCliOnly: Boolean(parsed.enforcedCliOnly),
      diagnostics: parsed.diagnostics ?? null
    };
    options?.onEvent?.({
      type: "done",
      message: { role: "assistant", content },
      contextTracker
    });

    return {
      content,
      model,
      modelTier,
      sessionId,
      raw: parsed
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    options?.onEvent?.({ type: "error", error: message });
    if (runId != null) {
      const now = new Date().toISOString();
      await db.run(
        `UPDATE agent_chat_runs
         SET status = 'failed', error = ?, finished_at = ?
         WHERE id = ?`,
        message,
        now,
        runId
      );
      await db.run(
        "UPDATE agent_instances SET status = ?, updated_at = ? WHERE user_id = ?",
        "error",
        now,
        user.id
      );
    }
    throw error;
  } finally {
    activeChatUsers.delete(user.id);
  }
}

export async function getAgentStatus(db: Database, user: AgentAuthUser): Promise<AgentStatus> {
  const paths = getUserAgentPaths(user.id);
  ensureDir(paths.workspaceDir);
  ensureDir(paths.sessionsDir);
  ensureDir(paths.userSkillsDir);
  ensureDir(AGENT_SHARED_SKILLS_DIR);

  const containerName = getContainerName(user.id);
  const inspect = await inspectContainer(containerName);
  const row = await db.get<{
    status: string | null;
    last_seen_at: string | null;
  }>(
    "SELECT status, last_seen_at FROM agent_instances WHERE user_id = ?",
    user.id
  );

  return {
    backend: "pi-agent",
    enabled: true,
    containerName,
    containerId: inspect?.Id ?? null,
    image: AGENT_DOCKER_IMAGE,
    runtimeScriptPath: AGENT_RUNTIME_SCRIPT_PATH,
    running: Boolean(inspect?.State?.Running),
    status: inspect?.State?.Status ?? row?.status ?? "missing",
    workspacePath: paths.workspaceDir,
    sessionsPath: paths.sessionsDir,
    userSkillsPath: paths.userSkillsDir,
    sharedSkillsPath: AGENT_SHARED_SKILLS_DIR,
    lastSeenAt: row?.last_seen_at ?? null
  };
}

function truncateTextToBytes(value: string, maxBytes: number) {
  const buffer = Buffer.from(value, "utf-8");
  if (buffer.byteLength <= maxBytes) {
    return { text: value, truncated: false };
  }
  return {
    text: buffer.subarray(0, maxBytes).toString("utf-8"),
    truncated: true
  };
}

async function fetchCapabilityRowsForUser(db: Database, userId: number): Promise<AgentCapabilityPackRow[]> {
  await ensureBuiltInCapabilityInstalls(db, userId);
  return db.all<AgentCapabilityPackRow[]>(
    `SELECT p.name,
            p.description,
            p.runtime,
            p.command_prefix_json,
            p.network_mode,
            p.enabled,
            p.source,
            p.version,
            i.installed_at,
            p.updated_at
       FROM agent_capability_packs p
  LEFT JOIN agent_user_capability_installs i
         ON i.capability_name = p.name
        AND i.user_id = ?
      ORDER BY p.name ASC`,
    userId
  );
}

async function getCapabilityRowForUser(db: Database, userId: number, capabilityName: string) {
  await ensureBuiltInCapabilityInstalls(db, userId);
  const normalizedName = capabilityName.trim().toLowerCase();
  if (!normalizedName) {
    throw new Error("Capability name is required.");
  }
  const row = await db.get<AgentCapabilityPackRow>(
    `SELECT p.name,
            p.description,
            p.runtime,
            p.command_prefix_json,
            p.network_mode,
            p.enabled,
            p.source,
            p.version,
            i.installed_at,
            p.updated_at
       FROM agent_capability_packs p
  LEFT JOIN agent_user_capability_installs i
         ON i.capability_name = p.name
        AND i.user_id = ?
      WHERE p.name = ?`,
    userId,
    normalizedName
  );
  if (!row) {
    throw new Error(`Unknown capability pack "${capabilityName}".`);
  }
  return row;
}

function resolveWorkingDirectory(paths: ReturnType<typeof getUserAgentPaths>, relativePath: string) {
  const targetDir = resolveWorkspacePath(paths.workspaceDir, relativePath || ".", true);
  if (!fs.existsSync(targetDir)) {
    throw new Error("Working directory does not exist.");
  }
  if (!fs.statSync(targetDir).isDirectory()) {
    throw new Error("Working directory is not a directory.");
  }
  return path.relative(paths.workspaceDir, targetDir).replace(/\\/g, "/") || ".";
}

async function executeEphemeralJobInSandbox(
  userId: number,
  paths: ReturnType<typeof getUserAgentPaths>,
  workingDirectory: string,
  command: string[],
  timeoutMs: number
) {
  const containerName = `${getContainerName(userId)}-job-${crypto.randomUUID().slice(0, 8)}`;
  const workdirInContainer = workingDirectory === "." ? "/workspace" : `/workspace/${workingDirectory}`;
  const runArgs = [
    "run",
    "--name",
    containerName,
    "--read-only",
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges",
    "--tmpfs",
    "/tmp:rw,noexec,nosuid,size=128m",
    "--tmpfs",
    "/run:rw,noexec,nosuid,size=32m",
    "--pids-limit",
    AGENT_PIDS_LIMIT,
    "--memory",
    AGENT_MEMORY_LIMIT,
    "--cpus",
    AGENT_CPUS,
    "--network",
    "none",
    "-u",
    "agent",
    "-w",
    workdirInContainer,
    "-v",
    `${paths.workspaceDir}:/workspace`,
    "-v",
    `${paths.userSkillsDir}:/home/agent/.pi/agent/skills:ro`,
    "-v",
    `${AGENT_SHARED_SKILLS_DIR}:${AGENT_SHARED_SKILLS_RUNTIME_PATH}:ro`,
    "-v",
    `${AGENT_SHARED_SKILLS_DIR}:${AGENT_SHARED_SKILLS_CONTAINER_PATH}:ro`,
    "-e",
    "HOME=/tmp",
    AGENT_DOCKER_IMAGE,
    ...command
  ];

  try {
    return await runCommand("docker", runArgs, { timeoutMs });
  } finally {
    await runCommand("docker", ["rm", "-f", containerName], { timeoutMs: 15_000 }).catch(() => null);
  }
}

function assertCapabilityInstalled(capability: AgentCapabilityPackSummary) {
  if (!capability.enabled) {
    throw new Error(`Capability pack "${capability.name}" is disabled.`);
  }
  if (!capability.installed) {
    throw new Error(`Capability pack "${capability.name}" is not installed for this user.`);
  }
}

function normalizeHost(value: string) {
  return value.trim().toLowerCase().replace(/\.$/, "");
}

function matchesAllowlistHostPattern(host: string, pattern: string) {
  const normalizedHost = normalizeHost(host);
  const normalizedPattern = normalizeHost(pattern);
  if (!normalizedPattern) return false;
  if (normalizedPattern.startsWith("*.")) {
    const suffix = normalizedPattern.slice(1);
    return normalizedHost.endsWith(suffix) && normalizedHost !== normalizedPattern.slice(2);
  }
  return normalizedHost === normalizedPattern;
}

function ipv4ToInt(ip: string) {
  return ip.split(".").reduce((acc, part) => (acc << 8) + Number.parseInt(part, 10), 0);
}

function isPrivateIpAddress(ip: string) {
  const family = net.isIP(ip);
  if (family === 4) {
    const value = ipv4ToInt(ip);
    const inRange = (start: string, end: string) => value >= ipv4ToInt(start) && value <= ipv4ToInt(end);
    return (
      inRange("0.0.0.0", "0.255.255.255") ||
      inRange("192.0.2.10", "192.0.2.10") ||
      inRange("100.64.0.0", "100.127.255.255") ||
      inRange("127.0.0.0", "127.255.255.255") ||
      inRange("169.254.0.0", "169.254.255.255") ||
      inRange("172.16.0.0", "172.31.255.255") ||
      inRange("192.168.0.0", "192.168.255.255")
    );
  }
  if (family === 6) {
    const normalized = ip.toLowerCase();
    if (normalized === "::1") return true;
    if (normalized.startsWith("fe80:")) return true;
    if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true;
    if (normalized.startsWith("::ffff:")) {
      const mapped = normalized.slice("::ffff:".length);
      if (net.isIP(mapped) === 4) return isPrivateIpAddress(mapped);
    }
  }
  return false;
}

async function assertHostResolvesToPublicIps(hostname: string) {
  if (net.isIP(hostname)) {
    throw new Error("Direct IP address fetches are not allowed.");
  }
  const records = await dns.lookup(hostname, { all: true, verbatim: true });
  if (!records.length) {
    throw new Error(`Unable to resolve ${hostname}.`);
  }
  for (const record of records) {
    if (isPrivateIpAddress(record.address)) {
      throw new Error(`Resolved address for ${hostname} is private or loopback.`);
    }
  }
}

function sanitizeHtmlToText(rawHtml: string) {
  return rawHtml
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<!--([\s\S]*?)-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

async function readResponseTextWithLimit(response: any, maxBytes: number) {
  if (!response.body) {
    return { text: "", truncated: false };
  }
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  let truncated = false;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = Buffer.from(value);
    if (totalBytes + chunk.byteLength > maxBytes) {
      const remaining = Math.max(0, maxBytes - totalBytes);
      if (remaining > 0) {
        chunks.push(chunk.subarray(0, remaining));
        totalBytes += remaining;
      }
      truncated = true;
      await reader.cancel();
      break;
    }
    chunks.push(chunk);
    totalBytes += chunk.byteLength;
  }
  return {
    text: Buffer.concat(chunks).toString("utf-8"),
    truncated
  };
}

async function resolveAllowlistedHost(db: Database, hostname: string) {
  await ensureBuiltInWebAllowlist(db);
  const rows = await db.all<AgentWebAllowlistRow[]>(
    "SELECT host_pattern, description, enabled, source, updated_at FROM agent_web_allowlist WHERE enabled = 1 ORDER BY host_pattern ASC"
  );
  const normalizedHost = normalizeHost(hostname);
  const match = rows.find((row) => matchesAllowlistHostPattern(normalizedHost, row.host_pattern));
  if (!match) {
    throw new Error(`Host "${hostname}" is not on the BenchOS allowlist.`);
  }
  return match;
}

export async function listCapabilityPacksForUser(db: Database, user: AgentAuthUser): Promise<AgentCapabilityPackSummary[]> {
  const rows = await fetchCapabilityRowsForUser(db, user.id);
  return rows.map(mapCapabilityPackRowToSummary);
}

export async function installCapabilityPackForUser(
  db: Database,
  actor: AgentAuthUser,
  capabilityName: string
): Promise<AgentCapabilityPackSummary> {
  const row = await getCapabilityRowForUser(db, actor.id, capabilityName);
  const capability = mapCapabilityPackRowToSummary(row);
  if (!capability.enabled) {
    throw new Error(`Capability pack "${capability.name}" is disabled.`);
  }
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO agent_user_capability_installs (user_id, capability_name, installed_by, installed_at, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id, capability_name) DO UPDATE SET
       updated_at = excluded.updated_at,
       installed_by = excluded.installed_by`,
    actor.id,
    capability.name,
    actor.id,
    now,
    now
  );
  const updated = await getCapabilityRowForUser(db, actor.id, capability.name);
  return mapCapabilityPackRowToSummary(updated);
}

export async function listExecJobsForUser(db: Database, user: AgentAuthUser, limit = 20): Promise<AgentExecJobSummary[]> {
  const rows = await db.all<AgentExecJobRow[]>(
    `SELECT id, user_id, capability_name, command_json, working_directory, network_mode, timeout_ms, status,
            exit_code, stdout_text, stderr_text, error_text, created_at, started_at, finished_at
       FROM agent_exec_jobs
      WHERE user_id = ?
      ORDER BY created_at DESC
      LIMIT ?`,
    user.id,
    Math.max(1, Math.min(limit, 100))
  );
  return rows.map(mapExecJobRowToSummary);
}

export async function submitExecJob(
  db: Database,
  user: AgentAuthUser,
  input: { capabilityName: string; argv: string[]; workingDirectory?: string; timeoutMs?: number }
): Promise<AgentExecJobSummary> {
  if (!input.argv.length) {
    throw new Error("Command arguments are required.");
  }
  const capability = mapCapabilityPackRowToSummary(await getCapabilityRowForUser(db, user.id, input.capabilityName));
  assertCapabilityInstalled(capability);
  const paths = getUserAgentPaths(user.id);
  ensureDir(paths.workspaceDir);
  ensureDir(paths.userSkillsDir);
  ensureDir(paths.jobsDir);
  const workingDirectory = resolveWorkingDirectory(paths, input.workingDirectory ?? ".");
  const timeoutMs = Math.max(1_000, Math.min(input.timeoutMs ?? AGENT_EXEC_TIMEOUT_MS, AGENT_EXEC_TIMEOUT_MS));
  const fullCommand = [...capability.commandPrefix, ...input.argv];
  const createdAt = new Date().toISOString();
  const insert = await db.run(
    `INSERT INTO agent_exec_jobs
       (user_id, capability_name, command_json, working_directory, network_mode, timeout_ms, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`,
    user.id,
    capability.name,
    JSON.stringify(fullCommand),
    workingDirectory,
    capability.networkMode,
    timeoutMs,
    createdAt
  );
  const jobId = Number(insert.lastID);
  const startedAt = new Date().toISOString();
  await db.run(
    "UPDATE agent_exec_jobs SET status = 'running', started_at = ? WHERE id = ? AND user_id = ?",
    startedAt,
    jobId,
    user.id
  );

  try {
    const result = await executeEphemeralJobInSandbox(user.id, paths, workingDirectory, fullCommand, timeoutMs);
    const stdout = truncateTextToBytes(result.stdout, AGENT_EXEC_STDIO_LIMIT_BYTES);
    const stderr = truncateTextToBytes(result.stderr, AGENT_EXEC_STDIO_LIMIT_BYTES);
    const finishedAt = new Date().toISOString();
    const status = result.code === 0 ? "succeeded" : "failed";
    const errorText =
      stdout.truncated || stderr.truncated
        ? "Output was truncated to fit BenchOS execution limits."
        : null;
    await db.run(
      `UPDATE agent_exec_jobs
          SET status = ?, exit_code = ?, stdout_text = ?, stderr_text = ?, error_text = ?, finished_at = ?
        WHERE id = ? AND user_id = ?`,
      status,
      result.code,
      stdout.text,
      stderr.text,
      errorText,
      finishedAt,
      jobId,
      user.id
    );
  } catch (error) {
    const finishedAt = new Date().toISOString();
    const message = error instanceof Error ? error.message : String(error);
    await db.run(
      `UPDATE agent_exec_jobs
          SET status = 'failed', error_text = ?, finished_at = ?
        WHERE id = ? AND user_id = ?`,
      message,
      finishedAt,
      jobId,
      user.id
    );
  }

  const row = await db.get<AgentExecJobRow>(
    `SELECT id, user_id, capability_name, command_json, working_directory, network_mode, timeout_ms, status,
            exit_code, stdout_text, stderr_text, error_text, created_at, started_at, finished_at
       FROM agent_exec_jobs
      WHERE id = ? AND user_id = ?`,
    jobId,
    user.id
  );
  if (!row) {
    throw new Error("Failed to load execution job result.");
  }
  return mapExecJobRowToSummary(row);
}

export async function listWebAllowlistEntries(db: Database): Promise<AgentWebAllowlistEntry[]> {
  await ensureBuiltInWebAllowlist(db);
  const rows = await db.all<AgentWebAllowlistRow[]>(
    `SELECT host_pattern, description, enabled, source, updated_at
       FROM agent_web_allowlist
      ORDER BY host_pattern ASC`
  );
  return rows.map(mapWebAllowlistRowToEntry);
}

export async function fetchAllowlistedWebContent(
  db: Database,
  _user: AgentAuthUser,
  targetUrl: string
): Promise<AgentWebFetchResult> {
  const initialUrl = new URL(targetUrl);
  if (!/^https?:$/.test(initialUrl.protocol)) {
    throw new Error("Only http and https URLs are allowed.");
  }

  let currentUrl = initialUrl;
  let matchedEntry = await resolveAllowlistedHost(db, currentUrl.hostname);
  await assertHostResolvesToPublicIps(currentUrl.hostname);

  for (let redirectCount = 0; redirectCount < 4; redirectCount += 1) {
    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), AGENT_WEB_FETCH_TIMEOUT_MS);
    try {
      const response = await fetch(currentUrl, {
        method: "GET",
        redirect: "manual",
        headers: {
          "user-agent": "BenchOS-Agent-WebFetch/1.0"
        },
        signal: controller.signal
      });

      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        if (!location) {
          throw new Error("Allowlisted fetch redirected without a Location header.");
        }
        currentUrl = new URL(location, currentUrl);
        if (!/^https?:$/.test(currentUrl.protocol)) {
          throw new Error("Redirected URL uses a disallowed protocol.");
        }
        matchedEntry = await resolveAllowlistedHost(db, currentUrl.hostname);
        await assertHostResolvesToPublicIps(currentUrl.hostname);
        continue;
      }

      const contentType = (response.headers.get("content-type") ?? "text/plain").split(";")[0].trim().toLowerCase();
      if (
        ![
          "text/plain",
          "text/html",
          "application/json",
          "text/xml",
          "application/xml"
        ].includes(contentType)
      ) {
        throw new Error(`Content type "${contentType}" is not allowed for BenchOS web fetch.`);
      }

      const body = await readResponseTextWithLimit(response, AGENT_WEB_FETCH_MAX_BYTES);
      const content = contentType === "text/html" ? sanitizeHtmlToText(body.text) : body.text.trim();
      return {
        url: initialUrl.toString(),
        finalUrl: currentUrl.toString(),
        status: response.status,
        contentType,
        content,
        truncated: body.truncated,
        hostPattern: matchedEntry.host_pattern
      };
    } finally {
      clearTimeout(timeoutHandle);
    }
  }

  throw new Error("Too many redirects while fetching allowlisted URL.");
}

export async function listSkillsForUser(db: Database, userId: number): Promise<AgentSkillSummary[]> {
  ensureDir(AGENT_SHARED_SKILLS_DIR);
  return listPersistedSharedSkillsForUser(db, userId);
}

export async function listSkillCatalogForUser(db: Database, user: AgentAuthUser): Promise<AgentSkillCatalog> {
  const skills = await listSkillsForUser(db, user.id);
  const shareRequests = await listSkillShareRequests(db, user);
  return {
    skills,
    shareRequests
  };
}

export function getAgentSharedSkillsDir() {
  ensureDir(AGENT_SHARED_SKILLS_DIR);
  return AGENT_SHARED_SKILLS_DIR;
}

export async function syncSharedSkillsFromDisk(db: Database) {
  ensureDir(AGENT_SHARED_SKILLS_DIR);
  const entries = collectSkillDirectoryEntries(AGENT_SHARED_SKILLS_DIR);
  const now = new Date().toISOString();
  const synced: AgentSkillSummary[] = [];
  const activeRelativePaths = new Set<string>(entries.map((entry) => entry.relativePath));

  for (const entry of entries) {
    const fallbackName = path.basename(entry.relativePath === "." ? "shared-skill" : entry.relativePath);
    const skill = readSkillFileAtPath(entry.filePath, fallbackName);
    const validation = validateSkillContent({
      name: skill.name,
      description: skill.description,
      relativePath: entry.relativePath,
      contentMd: skill.contentMd
    });
    assertValidSkill(validation);

    await db.run(
      `INSERT INTO agent_shared_skills
         (name, description, relative_path, source, version, enabled, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, NULL, ?, ?)
       ON CONFLICT(name) DO UPDATE SET
         description = excluded.description,
         relative_path = excluded.relative_path,
         updated_at = excluded.updated_at`,
      skill.name,
      skill.description,
      entry.relativePath,
      "host-manual",
      null,
      now,
      now
    );

    await db.run(
      `INSERT INTO agent_shared_skill_versions
         (skill_name, version_label, description, relative_path, content_md, source, archived_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`,
      skill.name,
      now,
      skill.description,
      entry.relativePath,
      skill.contentMd,
      "host-manual",
      now
    );
  }

  const existingRows = await db.all<Array<{ name: string; relative_path: string }>>(
    "SELECT name, relative_path FROM agent_shared_skills"
  );
  for (const row of existingRows) {
    if (getRequiredSharedSkillNames().has(row.name)) {
      continue;
    }
    if (activeRelativePaths.has(row.relative_path)) {
      continue;
    }
    await db.run("UPDATE agent_shared_skills SET enabled = 0, updated_at = ? WHERE name = ?", now, row.name);
  }

  const rows = await fetchSkillRowsForUser(db, 0);
  for (const row of rows) {
    synced.push(mapSharedSkillRowToSummary(row));
  }
  await refreshExistingAgentUserSettings(db);
  return synced;
}

export async function markSkillShareRequestReviewed(
  db: Database,
  actor: AgentAuthUser,
  requestId: number,
  status: "approved" | "rejected",
  decisionNote?: string
) {
  if (actor.role !== "admin") {
    throw new Error("Only admins can review share requests.");
  }
  const request = await fetchSkillShareRequestRow(db, requestId);
  if (!request) {
    throw new Error("Share request not found.");
  }
  if (request.status !== "pending") {
    throw new Error("Only pending share requests can be reviewed.");
  }
  const now = new Date().toISOString();
  await db.run(
    `UPDATE agent_skill_share_requests
     SET status = ?,
         reviewed_by_user_id = ?,
         reviewed_at = ?,
         decision_note = ?,
         updated_at = ?
     WHERE id = ?`,
    status,
    actor.id,
    now,
    decisionNote?.trim() || null,
    now,
    requestId
  );
  const updated = await fetchSkillShareRequestRow(db, requestId);
  if (!updated) {
    throw new Error("Failed to load reviewed share request.");
  }
  return mapSkillShareRequestRow(updated);
}

export function validateUserSkillDraft(input: UpsertUserSkillInput) {
  const name = input.name.trim();
  const description = input.description.trim();
  const relativePath = validateSkillRelativePath(input.relativePath?.trim() || slugifySkillName(name));
  const contentMd = buildSkillMarkdown(name, description, input.contentMd);
  return validateSkillContent({ name, description, relativePath, contentMd });
}

export async function upsertUserSkill(
  db: Database,
  actor: AgentAuthUser,
  input: UpsertUserSkillInput
): Promise<AgentSkillSummary> {
  const name = input.name.trim();
  if (!name) {
    throw new Error("Skill name is required.");
  }
  const description = input.description.trim();
  if (!description) {
    throw new Error("Skill description is required.");
  }
  const relativePath = validateSkillRelativePath(input.relativePath?.trim() || slugifySkillName(name));
  const contentMd = buildSkillMarkdown(name, description, input.contentMd);
  const validation = validateSkillContent({ name, description, relativePath, contentMd });
  assertValidSkill(validation);

  const { skillDir } = resolveUserSkillDirectory(actor.id, relativePath);
  ensureDir(skillDir);
  fs.writeFileSync(path.join(skillDir, SKILL_FILE_NAME), contentMd, "utf-8");
  await writeAgentSettings(db, actor.id);

  const skills = await listSkillsForUser(db, actor.id);
  const target = skills.find((skill) => skill.scope === "user" && skill.relativePath === relativePath);
  if (!target) {
    throw new Error("Failed to load saved user skill.");
  }
  return target;
}

export async function deleteUserSkill(db: Database, actor: AgentAuthUser, relativePath: string) {
  const target = resolveUserSkillDirectory(actor.id, relativePath);
  if (!fs.existsSync(target.skillDir)) {
    throw new Error("User skill not found.");
  }
  fs.rmSync(target.skillDir, { recursive: true, force: true });
  await db.run(
    "DELETE FROM agent_skill_share_requests WHERE requesting_user_id = ? AND relative_path = ? AND status = 'pending'",
    actor.id,
    target.relativePath
  );
  await writeAgentSettings(db, actor.id);
  return { relativePath: target.relativePath };
}

async function fetchSkillShareRequestRow(db: Database, requestId: number) {
  const row = await db.get<AgentSkillShareRequestRow>(
    `SELECT
       r.id,
       r.requesting_user_id,
       requester.name AS requester_name,
       requester.email AS requester_email,
       r.skill_name,
       r.relative_path,
       r.submitted_description,
       r.submitted_content_md,
       r.note,
       r.status,
       r.reviewed_by_user_id,
       reviewer.name AS reviewed_by_name,
       reviewer.email AS reviewed_by_email,
       r.reviewed_at,
       r.decision_note,
       r.created_at,
       r.updated_at
     FROM agent_skill_share_requests r
     LEFT JOIN users requester ON requester.id = r.requesting_user_id
     LEFT JOIN users reviewer ON reviewer.id = r.reviewed_by_user_id
     WHERE r.id = ?`,
    requestId
  );
  return row ?? null;
}

function mapSkillShareRequestRow(row: AgentSkillShareRequestRow): AgentSkillShareRequestSummary {
  return {
    id: row.id,
    skillName: row.skill_name,
    relativePath: row.relative_path,
    submittedDescription: row.submitted_description,
    submittedContentMd: row.submitted_content_md,
    note: row.note,
    status: row.status as "pending" | "approved" | "rejected",
    requestingUserId: row.requesting_user_id,
    requesterName: row.requester_name,
    requesterEmail: row.requester_email,
    reviewedByUserId: row.reviewed_by_user_id,
    reviewedByName: row.reviewed_by_name,
    reviewedByEmail: row.reviewed_by_email,
    reviewedAt: row.reviewed_at,
    decisionNote: row.decision_note,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export async function listSkillShareRequests(db: Database, actor: AgentAuthUser): Promise<AgentSkillShareRequestSummary[]> {
  const rows = await db.all<AgentSkillShareRequestRow[]>(
    `SELECT
       r.id,
       r.requesting_user_id,
       requester.name AS requester_name,
       requester.email AS requester_email,
       r.skill_name,
       r.relative_path,
       r.submitted_description,
       r.submitted_content_md,
       r.note,
       r.status,
       r.reviewed_by_user_id,
       reviewer.name AS reviewed_by_name,
       reviewer.email AS reviewed_by_email,
       r.reviewed_at,
       r.decision_note,
       r.created_at,
       r.updated_at
     FROM agent_skill_share_requests r
     LEFT JOIN users requester ON requester.id = r.requesting_user_id
     LEFT JOIN users reviewer ON reviewer.id = r.reviewed_by_user_id
     ${actor.role === "admin" ? "" : "WHERE r.requesting_user_id = ?"}
     ORDER BY
       CASE r.status WHEN 'pending' THEN 0 WHEN 'rejected' THEN 1 ELSE 2 END,
       r.updated_at DESC,
       r.id DESC`,
    ...(actor.role === "admin" ? [] : [actor.id])
  );
  return rows.map(mapSkillShareRequestRow);
}

export async function submitSkillShareRequest(
  db: Database,
  actor: AgentAuthUser,
  input: { name?: string; relativePath?: string; note?: string }
): Promise<AgentSkillShareRequestSummary> {
  const requestedRelativePath = input.relativePath?.trim();
  const relativePath = requestedRelativePath
    ? validateSkillRelativePath(requestedRelativePath)
    : validateSkillRelativePath(slugifySkillName((input.name ?? "").trim()));
  const { skillDir } = resolveUserSkillDirectory(actor.id, relativePath);
  const skillFilePath = path.join(skillDir, SKILL_FILE_NAME);
  if (!fs.existsSync(skillFilePath)) {
    throw new Error("User skill not found.");
  }
  const fallbackName = input.name?.trim() || path.basename(relativePath);
  const skill = readSkillFileAtPath(skillFilePath, fallbackName);
  const validation = validateSkillContent({
    name: skill.name,
    description: skill.description,
    relativePath,
    contentMd: skill.contentMd
  });
  assertValidSkill(validation);

  const pending = await db.get<{ id: number }>(
    "SELECT id FROM agent_skill_share_requests WHERE requesting_user_id = ? AND relative_path = ? AND status = 'pending' LIMIT 1",
    actor.id,
    relativePath
  );
  if (pending) {
    throw new Error("A share request is already pending for this skill.");
  }

  const now = new Date().toISOString();
  const result = await db.run(
    `INSERT INTO agent_skill_share_requests
       (requesting_user_id, skill_name, relative_path, submitted_description, submitted_content_md, note, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
    actor.id,
    skill.name,
    relativePath,
    skill.description,
    skill.contentMd,
    input.note?.trim() || null,
    now,
    now
  );
  const request = await fetchSkillShareRequestRow(db, Number(result.lastID));
  if (!request) {
    throw new Error("Failed to load share request.");
  }
  return mapSkillShareRequestRow(request);
}

async function archiveSharedSkillVersion(db: Database, actor: AgentAuthUser | null, skillName: string) {
  const existing = await db.get<{
    name: string;
    description: string;
    relative_path: string;
    source: string | null;
  }>(
    "SELECT name, description, relative_path, source FROM agent_shared_skills WHERE name = ?",
    skillName
  );
  if (!existing) {
    return;
  }
  const { skillDir } = resolveSharedSkillDirectory(existing.relative_path);
  const skillFilePath = path.join(skillDir, SKILL_FILE_NAME);
  if (!fs.existsSync(skillFilePath)) {
    return;
  }
  const contentMd = fs.readFileSync(skillFilePath, "utf-8");
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO agent_shared_skill_versions
       (skill_name, version_label, description, relative_path, content_md, source, archived_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    skillName,
    now,
    existing.description,
    existing.relative_path,
    contentMd,
    existing.source,
    actor?.id ?? null,
    now
  );

  const archiveDir = path.join(AGENT_SHARED_SKILL_ARCHIVE_DIR, slugifySkillName(skillName), now.replace(/[:.]/g, "-"));
  ensureDir(path.dirname(archiveDir));
  fs.cpSync(skillDir, archiveDir, { recursive: true, force: true });
}

export async function listSharedSkillVersions(
  db: Database,
  actor: AgentAuthUser,
  skillName: string
): Promise<AgentSharedSkillVersionSummary[]> {
  if (actor.role !== "admin") {
    throw new Error("Only admins can review shared skill versions.");
  }
  const normalizedName = skillName.trim();
  const rows = await db.all<AgentSharedSkillVersionRow[]>(
    `SELECT id, skill_name, version_label, description, relative_path, content_md, source, archived_by, created_at
     FROM agent_shared_skill_versions
     WHERE skill_name = ?
     ORDER BY created_at DESC, id DESC`,
    normalizedName
  );
  return rows.map((row) => ({
    id: row.id,
    skillName: row.skill_name,
    versionLabel: row.version_label,
    description: row.description,
    relativePath: row.relative_path,
    contentMd: row.content_md,
    source: row.source,
    archivedBy: row.archived_by,
    createdAt: row.created_at
  }));
}

export function readSharedSkillContent(relativePath: string) {
  const { skillDir, relativePath: normalizedRelativePath } = resolveSharedSkillDirectory(relativePath);
  const skillFilePath = path.join(skillDir, SKILL_FILE_NAME);
  if (!fs.existsSync(skillFilePath)) {
    throw new Error("Shared skill not found.");
  }
  const stat = fs.statSync(skillFilePath);
  if (!stat.isFile()) {
    throw new Error("Shared skill file is invalid.");
  }
  const contentMd = fs.readFileSync(skillFilePath, "utf-8");
  return {
    relativePath: normalizedRelativePath,
    contentMd,
    sizeBytes: stat.size,
    modifiedAt: stat.mtime.toISOString()
  };
}

export async function approveSkillShareRequest(
  db: Database,
  actor: AgentAuthUser,
  requestId: number,
  decisionNote?: string
) {
  if (actor.role !== "admin") {
    throw new Error("Only admins can approve share requests.");
  }
  const request = await fetchSkillShareRequestRow(db, requestId);
  if (!request) {
    throw new Error("Share request not found.");
  }
  if (request.status !== "pending") {
    throw new Error("Only pending share requests can be approved.");
  }

  const parsed = readSkillMetadataFromContent(request.submitted_content_md, request.skill_name);
  const skill = await upsertSharedSkill(db, actor, {
    name: parsed.name,
    description: request.submitted_description,
    relativePath: request.relative_path,
    contentMd: request.submitted_content_md,
    source: `share-request:${request.id}:user:${request.requesting_user_id}`,
    enabled: true
  });

  const now = new Date().toISOString();
  await db.run(
    `UPDATE agent_skill_share_requests
     SET status = 'approved',
         reviewed_by_user_id = ?,
         reviewed_at = ?,
         decision_note = ?,
         updated_at = ?
     WHERE id = ?`,
    actor.id,
    now,
    decisionNote?.trim() || null,
    now,
    requestId
  );

  const updated = await fetchSkillShareRequestRow(db, requestId);
  return {
    skill,
    request: updated ? mapSkillShareRequestRow(updated) : mapSkillShareRequestRow(request)
  };
}

export async function rejectSkillShareRequest(
  db: Database,
  actor: AgentAuthUser,
  requestId: number,
  decisionNote?: string
) {
  if (actor.role !== "admin") {
    throw new Error("Only admins can reject share requests.");
  }
  const request = await fetchSkillShareRequestRow(db, requestId);
  if (!request) {
    throw new Error("Share request not found.");
  }
  if (request.status !== "pending") {
    throw new Error("Only pending share requests can be rejected.");
  }
  const now = new Date().toISOString();
  await db.run(
    `UPDATE agent_skill_share_requests
     SET status = 'rejected',
         reviewed_by_user_id = ?,
         reviewed_at = ?,
         decision_note = ?,
         updated_at = ?
     WHERE id = ?`,
    actor.id,
    now,
    decisionNote?.trim() || null,
    now,
    requestId
  );
  const updated = await fetchSkillShareRequestRow(db, requestId);
  if (!updated) {
    throw new Error("Failed to load rejected share request.");
  }
  return mapSkillShareRequestRow(updated);
}

export async function restoreSharedSkillVersion(db: Database, actor: AgentAuthUser, versionId: number) {
  if (actor.role !== "admin") {
    throw new Error("Only admins can restore shared skill versions.");
  }
  const version = await db.get<AgentSharedSkillVersionRow>(
    `SELECT id, skill_name, version_label, description, relative_path, content_md, source, archived_by, created_at
     FROM agent_shared_skill_versions
     WHERE id = ?`,
    versionId
  );
  if (!version) {
    throw new Error("Shared skill version not found.");
  }
  return upsertSharedSkill(db, actor, {
    name: version.skill_name,
    description: version.description,
    relativePath: version.relative_path,
    contentMd: version.content_md,
    source: version.source,
    version: version.version_label,
    enabled: true
  });
}

export async function upsertSharedSkill(
  db: Database,
  actor: AgentAuthUser,
  input: UpsertSharedSkillInput
): Promise<AgentSkillSummary> {
  if (actor.role !== "admin") {
    throw new Error("Only admins can manage shared skills.");
  }

  const name = input.name.trim();
  if (!name) {
    throw new Error("Skill name is required.");
  }
  const description = input.description.trim();
  if (!description) {
    throw new Error("Skill description is required.");
  }

  const relativePath = validateSkillRelativePath(input.relativePath?.trim() || slugifySkillName(name));
  const enabled = input.enabled === undefined ? true : Boolean(input.enabled);
  const source = input.source?.trim() || null;
  const version = input.version?.trim() || null;
  const contentMd =
    input.contentMd !== undefined ? buildSkillMarkdown(name, description, input.contentMd) : undefined;
  if (contentMd !== undefined) {
    const validation = validateSkillContent({ name, description, relativePath, contentMd });
    assertValidSkill(validation);
  }

  const { skillDir: hostSkillDir } = resolveSharedSkillDirectory(relativePath);
  await archiveSharedSkillVersion(db, actor, name);
  ensureDir(hostSkillDir);

  if (contentMd !== undefined) {
    fs.writeFileSync(path.join(hostSkillDir, SKILL_FILE_NAME), contentMd, "utf-8");
  }

  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO agent_shared_skills
       (name, description, relative_path, source, version, enabled, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(name) DO UPDATE SET
       description = excluded.description,
       relative_path = excluded.relative_path,
       source = excluded.source,
       version = excluded.version,
       enabled = excluded.enabled,
       updated_at = excluded.updated_at`,
    name,
    description,
    relativePath,
    source,
    version,
    enabled ? 1 : 0,
    actor.id,
    now,
    now
  );

  await refreshExistingAgentUserSettings(db);

  const rows = await fetchSkillRowsForUser(db, actor.id);
  const target = rows.find((row) => row.name === name);
  if (!target) {
    throw new Error("Failed to load saved skill.");
  }
  return mapSharedSkillRowToSummary(target);
}

export async function setUserSkillOverride(
  db: Database,
  user: AgentAuthUser,
  skillName: string,
  enabled: boolean
): Promise<AgentSkillSummary> {
  await ensureBuiltInSharedSkills(db);
  const normalizedName = skillName.trim();
  if (!normalizedName) {
    throw new Error("Skill name is required.");
  }
  if (!enabled && getRequiredSharedSkillNames().has(normalizedName)) {
    throw new Error("This shared skill is required and cannot be disabled.");
  }
  const skill = await db.get<{ name: string }>("SELECT name FROM agent_shared_skills WHERE name = ?", normalizedName);
  if (!skill) {
    throw new Error("Shared skill not found.");
  }

  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO agent_user_skill_overrides (user_id, skill_name, enabled, updated_by, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id, skill_name) DO UPDATE SET
       enabled = excluded.enabled,
       updated_by = excluded.updated_by,
       updated_at = excluded.updated_at`,
    user.id,
    normalizedName,
    enabled ? 1 : 0,
    user.id,
    now
  );

  await writeAgentSettings(db, user.id);
  const rows = await fetchSkillRowsForUser(db, user.id);
  const target = rows.find((row) => row.name === normalizedName);
  if (!target) {
    throw new Error("Failed to load skill state.");
  }
  return mapSharedSkillRowToSummary(target);
}

export function listWorkspaceFiles(user: AgentAuthUser, relativePath: string) {
  const paths = getUserAgentPaths(user.id);
  ensureDir(paths.workspaceDir);
  const targetDir = resolveWorkspacePath(paths.workspaceDir, relativePath, true);
  if (!fs.existsSync(targetDir)) {
    throw new Error("Path does not exist.");
  }
  const stat = fs.statSync(targetDir);
  if (!stat.isDirectory()) {
    throw new Error("Path is not a directory.");
  }

  const entries = fs
    .readdirSync(targetDir, { withFileTypes: true })
    .map((entry) => {
      const absPath = path.join(targetDir, entry.name);
      const itemStat = fs.statSync(absPath);
      const relPath = path.relative(paths.workspaceDir, absPath).replace(/\\/g, "/");
      const item: AgentSandboxFileEntry = {
        name: entry.name,
        path: relPath,
        type: entry.isDirectory() ? "directory" : "file",
        sizeBytes: entry.isDirectory() ? 0 : itemStat.size,
        modifiedAt: itemStat.mtime.toISOString()
      };
      return item;
    })
    .sort((a, b) => {
      if (a.type !== b.type) return a.type === "directory" ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

  return {
    path: path.relative(paths.workspaceDir, targetDir).replace(/\\/g, "/") || ".",
    entries
  };
}

export function readWorkspaceFile(user: AgentAuthUser, relativePath: string) {
  const paths = getUserAgentPaths(user.id);
  ensureDir(paths.workspaceDir);
  const filePath = resolveWorkspacePath(paths.workspaceDir, relativePath, false);
  if (!fs.existsSync(filePath)) {
    throw new Error("File does not exist.");
  }
  const stat = fs.statSync(filePath);
  if (!stat.isFile()) {
    throw new Error("Path is not a file.");
  }
  if (stat.size > AGENT_MAX_TEXT_FILE_BYTES) {
    throw new Error(`File exceeds max readable size (${AGENT_MAX_TEXT_FILE_BYTES} bytes).`);
  }
  const content = fs.readFileSync(filePath, "utf-8");
  return {
    path: path.relative(paths.workspaceDir, filePath).replace(/\\/g, "/"),
    sizeBytes: stat.size,
    modifiedAt: stat.mtime.toISOString(),
    content
  };
}

export function readWorkspaceBinaryFile(user: AgentAuthUser, relativePath: string) {
  const paths = getUserAgentPaths(user.id);
  ensureDir(paths.workspaceDir);
  const filePath = resolveWorkspacePath(paths.workspaceDir, relativePath, false);
  if (!fs.existsSync(filePath)) {
    throw new Error("File does not exist.");
  }
  const stat = fs.statSync(filePath);
  if (!stat.isFile()) {
    throw new Error("Path is not a file.");
  }
  if (stat.size > AGENT_MAX_BINARY_FILE_BYTES) {
    throw new Error(`File exceeds max readable size (${AGENT_MAX_BINARY_FILE_BYTES} bytes).`);
  }
  return {
    path: path.relative(paths.workspaceDir, filePath).replace(/\\/g, "/"),
    sizeBytes: stat.size,
    modifiedAt: stat.mtime.toISOString(),
    content: fs.readFileSync(filePath)
  };
}

export function writeWorkspaceFile(user: AgentAuthUser, relativePath: string, content: string) {
  const paths = getUserAgentPaths(user.id);
  ensureDir(paths.workspaceDir);
  const filePath = resolveWorkspacePath(paths.workspaceDir, relativePath, false);
  ensureDir(path.dirname(filePath));
  fs.writeFileSync(filePath, content, "utf-8");
  const stat = fs.statSync(filePath);
  return {
    path: path.relative(paths.workspaceDir, filePath).replace(/\\/g, "/"),
    sizeBytes: stat.size,
    modifiedAt: stat.mtime.toISOString()
  };
}

export function writeWorkspaceBinaryFile(user: AgentAuthUser, relativePath: string, content: Buffer) {
  if (content.byteLength > AGENT_MAX_BINARY_FILE_BYTES) {
    throw new Error(`File exceeds max upload size (${AGENT_MAX_BINARY_FILE_BYTES} bytes).`);
  }
  const paths = getUserAgentPaths(user.id);
  ensureDir(paths.workspaceDir);
  const filePath = resolveWorkspacePath(paths.workspaceDir, relativePath, false);
  ensureDir(path.dirname(filePath));
  fs.writeFileSync(filePath, content);
  const stat = fs.statSync(filePath);
  return {
    path: path.relative(paths.workspaceDir, filePath).replace(/\\/g, "/"),
    sizeBytes: stat.size,
    modifiedAt: stat.mtime.toISOString()
  };
}

export function createWorkspaceDirectory(user: AgentAuthUser, relativePath: string) {
  const paths = getUserAgentPaths(user.id);
  ensureDir(paths.workspaceDir);
  const targetDir = resolveWorkspacePath(paths.workspaceDir, relativePath, false);
  fs.mkdirSync(targetDir, { recursive: true });
  return {
    path: path.relative(paths.workspaceDir, targetDir).replace(/\\/g, "/")
  };
}

export function deleteWorkspacePath(user: AgentAuthUser, relativePath: string) {
  const paths = getUserAgentPaths(user.id);
  ensureDir(paths.workspaceDir);
  const targetPath = resolveWorkspacePath(paths.workspaceDir, relativePath, false);
  if (!fs.existsSync(targetPath)) {
    throw new Error("Path does not exist.");
  }
  fs.rmSync(targetPath, { recursive: true, force: false });
  return {
    path: path.relative(paths.workspaceDir, targetPath).replace(/\\/g, "/")
  };
}

export function getAgentContainerNameForUser(userId: number) {
  return getContainerName(userId);
}
