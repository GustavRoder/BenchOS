import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { SocketModeClient } from "@slack/socket-mode";
import { WebClient } from "@slack/web-api";
import type { Database } from "sqlite";
import { getUserAgentPaths, runAgentChatTurn } from "./agentRuntime.js";
import { projectRootDir } from "./runtimeConfig.js";

export type SlackBridgeUser = {
  id: number;
  email: string;
  name: string;
  role: "admin" | "user";
  scopes?: string[];
  actor?: string;
};

type SlackBotDependencies = {
  getDb: () => Promise<Database>;
  createAgentTokenForUser: (user: SlackBridgeUser) => string;
  logAudit: (
    db: Database,
    user: SlackBridgeUser,
    action: string,
    entityType: string,
    entityId: number | null,
    details?: Record<string, unknown>
  ) => Promise<void>;
  normalizeEmailAddress: (email: string) => string;
};

type SlackBotConfig = {
  enabled: boolean;
  botToken: string;
  appToken: string;
  allowedTeamId: string;
  allowedChannelIds: Set<string>;
  autoLinkByEmail: boolean;
  historyLimit: number;
};

type SlackConversation = {
  id: number;
  key: string;
  replyThreadTs: string | null;
};

type SlackConversationMessage = {
  role: "user" | "assistant";
  content: string;
};

type SlackFileUploadRequest = {
  path?: string;
  filename?: string;
  title?: string;
  content?: string;
  comment?: string;
  altText?: string;
};

type NotebookAttachment = {
  id: number;
  fileName: string;
  fileUrl: string;
  mimeType?: string | null;
  sizeBytes?: number | null;
};

type NotebookAttachmentPreview = NotebookAttachment & {
  objectUrl: string | null;
};

const SLACK_PROGRESS_PING_DELAY_MS = 60_000;
const SLACK_AGENT_TURN_TIMEOUT_MS = parsePositiveInteger(process.env.BENCHOS_AGENT_TURN_TIMEOUT_MS, 5 * 60 * 1000);
const SLACK_FILE_MARKER_REGEX = /<!--\s*LABBOOK_SLACK_FILES:\s*([\s\S]*?)\s*-->/i;
const SLACK_FILE_PATH_PATTERN = /(?:^|[\s(>])((?:(?:sandbox:)?\/workspace\/|(?:sandbox:)?workspace\/|\.\/|[A-Za-z0-9._-]+\/)[^\s`"'()<>\]]+\.[A-Za-z0-9]+)(?=$|[\s).,;:!?])/g;
const SLACK_FILE_LINK_PATTERN = /\[([^\]]+)\]\(((?:(?:sandbox:)?\/workspace\/|(?:sandbox:)?workspace\/|\.\/|[A-Za-z0-9._-]+\/)[^\s`"'()<>]+\.[A-Za-z0-9]+)\)/g;
const NOTEBOOK_ENTRY_EXPORT_PDF_PATTERN = /(?:^|\/)entry_(\d+)(?:_[^\/]*)?\.pdf$/i;

let slackBotStartPromise: Promise<void> | null = null;

class ResilientSocketModeClient extends SocketModeClient {
  protected override async onWebSocketMessage(payload: { data: string }): Promise<void> {
    try {
      await super.onWebSocketMessage(payload);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes("Unhandled event 'server explicit disconnect' in state 'connecting'")) {
        console.warn("[slack] Ignoring Socket Mode disconnect during handshake; waiting for reconnect.");
        return;
      }
      throw error;
    }
  }
}

function parseBoolean(value: string | undefined, fallback: boolean) {
  const normalized = String(value ?? "").trim().toLowerCase();
  if (!normalized) return fallback;
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  return fallback;
}

function parsePositiveInteger(value: string | undefined, fallback: number) {
  const parsed = Number.parseInt(String(value ?? "").trim(), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseCsvSet(value: string | undefined) {
  return new Set(
    String(value ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean)
  );
}

function loadSlackConfigFromEnv(): SlackBotConfig | null {
  const enabled = parseBoolean(process.env.SLACK_ENABLED, false);
  const botToken = String(process.env.SLACK_BOT_TOKEN ?? "").trim();
  const appToken = String(process.env.SLACK_APP_TOKEN ?? "").trim();
  if (!enabled) {
    return null;
  }
  if (!botToken || !appToken) {
    throw new Error("Slack bot is enabled but SLACK_BOT_TOKEN or SLACK_APP_TOKEN is missing.");
  }
  const rawLimit = Number(process.env.SLACK_HISTORY_LIMIT ?? 20);
  return {
    enabled,
    botToken,
    appToken,
    allowedTeamId: String(process.env.SLACK_ALLOWED_TEAM_ID ?? "").trim(),
    allowedChannelIds: parseCsvSet(process.env.SLACK_ALLOWED_CHANNEL_IDS),
    autoLinkByEmail: parseBoolean(process.env.SLACK_AUTO_LINK_BY_EMAIL, true),
    historyLimit: Number.isFinite(rawLimit) ? Math.max(1, Math.min(50, Math.round(rawLimit))) : 20
  };
}

function asRecord(value: unknown) {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function asString(value: unknown) {
  return typeof value === "string" ? value : "";
}

function truncateSlackText(value: string) {
  const trimmed = value.trim();
  if (trimmed.length <= 39_000) return trimmed;
  return `${trimmed.slice(0, 38_000).trim()}\n\n[truncated for Slack]`;
}

function formatSlackEstimatedTime(remainingMs: number) {
  const minutes = Math.max(1, Math.round(remainingMs / 60_000));
  return minutes === 1 ? "about 1 minute" : `about ${minutes} minutes`;
}

function normalizeBaseUrl(value: string | undefined) {
  const trimmed = String(value ?? "").trim();
  return trimmed ? trimmed.replace(/\/+$/, "") : null;
}

function getSlackLabbookApiBaseUrl() {
  const configured =
    normalizeBaseUrl(process.env.BENCHOS_AGENT_LABBOOK_API_BASE_URL) ||
    normalizeBaseUrl(process.env.APP_BASE_URL);
  if (configured) {
    return configured;
  }
  const host = String(process.env.HOST ?? "").trim();
  const port = String(process.env.PORT ?? "4000").trim() || "4000";
  const resolvedHost = !host || host === "0.0.0.0" || host === "::" ? "127.0.0.1" : host;
  return `http://${resolvedHost}:${port}`;
}

export function extractSlackFileUploadRequests(content: string) {
  const pathCandidates = extractSlackFilePaths(content);
  const match = SLACK_FILE_MARKER_REGEX.exec(content);
  if (!match) {
    return { content: stripSlackFilePaths(content), files: pathCandidates.map((pathValue) => ({ path: pathValue })) };
  }

  let files: SlackFileUploadRequest[] = [];
  const rawJson = match[1].trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      if (Array.isArray(parsed)) {
        files = parsed.filter((item): item is SlackFileUploadRequest => Boolean(item && typeof item === "object"));
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn("[slack] unable to parse file upload marker", message);
    }
  }

  const mergedFiles = new Map<string, SlackFileUploadRequest>();
  const pathRequests: SlackFileUploadRequest[] = pathCandidates.map((pathValue) => ({ path: pathValue }));
  for (const request of [...files, ...pathRequests]) {
    const key = [request.path ?? "", request.filename ?? "", request.title ?? "", request.content ?? ""].join("|");
    if (!mergedFiles.has(key)) {
      mergedFiles.set(key, request);
    }
  }

  return {
    content: stripSlackFilePaths(content.replace(match[0], "")),
    files: Array.from(mergedFiles.values())
  };
}

export function extractNotebookEntryPdfId(request: SlackFileUploadRequest) {
  const candidates = [request.path, request.filename, request.title]
    .map((value) => String(value ?? "").trim())
    .filter(Boolean);
  for (const candidate of candidates) {
    const normalized = candidate.replace(/\\/g, "/");
    const match = NOTEBOOK_ENTRY_EXPORT_PDF_PATTERN.exec(normalized);
    if (match) {
      const entryId = Number(match[1]);
      if (Number.isFinite(entryId)) {
        return entryId;
      }
    }
  }
  return null;
}

function sanitizeSlackPathToken(rawValue: string) {
  const trimmed = rawValue
    .trim()
    .replace(/^[`"'(<\[]+/, "")
    .replace(/[`"')>\],;:.!?]+$/, "");
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return null;

  let normalized = trimmed.replace(/\\/g, "/");
  if (normalized.startsWith("sandbox:")) {
    normalized = normalized.slice("sandbox:".length);
  }
  if (normalized.startsWith("/workspace/")) {
    normalized = normalized.slice("/workspace/".length);
  } else if (normalized === "/workspace") {
    return null;
  } else if (normalized.startsWith("workspace/")) {
    normalized = normalized.slice("workspace/".length);
  } else if (normalized.startsWith("./")) {
    normalized = normalized.slice(2);
  } else if (normalized.startsWith("/")) {
    return null;
  }

  const collapsed = path.posix.normalize(normalized).replace(/^\/+/, "");
  if (!collapsed || collapsed === "." || collapsed === ".." || collapsed.startsWith("../")) {
    return null;
  }
  return collapsed;
}

function extractSlackFilePaths(content: string) {
  const matches = new Set<string>();
  for (const match of content.matchAll(SLACK_FILE_PATH_PATTERN)) {
    const candidate = sanitizeSlackPathToken(match[1]);
    if (candidate) {
      matches.add(candidate);
    }
  }
  return Array.from(matches);
}

function stripSlackFilePaths(content: string) {
  if (!content) return content;
  return content
    .replace(SLACK_FILE_LINK_PATTERN, (full, _label, pathValue) => {
      const candidate = sanitizeSlackPathToken(pathValue);
      return candidate ? " " : full;
    })
    .replace(SLACK_FILE_PATH_PATTERN, (full, pathValue) => {
      const candidate = sanitizeSlackPathToken(pathValue);
      return candidate ? " " : full;
    })
    .replace(/\s+/g, " ")
    .trim();
}

function resolveSlackUploadPath(workspaceDir: string, relativePath: string) {
  const trimmed = String(relativePath ?? "").trim();
  if (!trimmed) return null;
  const normalized = trimmed.startsWith("/workspace/")
    ? trimmed.slice("/workspace/".length)
    : trimmed === "/workspace"
      ? ""
      : trimmed;
  const absolute = path.resolve(workspaceDir, normalized);
  if (absolute !== workspaceDir && !absolute.startsWith(`${workspaceDir}${path.sep}`)) {
    return null;
  }
  return absolute;
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatAttachmentSize(sizeBytes?: number | null) {
  if (!sizeBytes || sizeBytes <= 0) return "Unknown size";
  if (sizeBytes < 1024) return `${sizeBytes} B`;
  if (sizeBytes < 1024 * 1024) return `${Math.round(sizeBytes / 1024)} KB`;
  return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`;
}

function injectPrintableBaseHref(html: string, baseHref: string) {
  const baseTag = `<base href="${escapeHtml(baseHref.endsWith("/") ? baseHref : `${baseHref}/`)}" />`;
  if (html.includes("</head>")) {
    return html.replace("</head>", `${baseTag}</head>`);
  }
  return `${baseTag}${html}`;
}

function buildPrintableEntryHtml(
  html: string,
  attachments: NotebookAttachmentPreview[]
) {
  const attachmentMarkup = attachments.length
    ? `
      <section class="entry-export-attachments">
        <hr />
        <h2>Attachments</h2>
        ${attachments
          .map((attachment) => {
            const attachmentTitle = escapeHtml(attachment.fileName);
            const attachmentSize = escapeHtml(formatAttachmentSize(attachment.sizeBytes));
            const previewUrl = attachment.objectUrl ? escapeHtml(attachment.objectUrl) : "";
            const isImage = Boolean(attachment.mimeType?.startsWith("image/") && attachment.objectUrl);
            const isPdf = attachment.mimeType === "application/pdf" && attachment.objectUrl;
            return `
              <article class="entry-export-attachment">
                <div class="entry-export-attachment-header">
                  <div>
                    <h3>${attachmentTitle}</h3>
                    <p>${escapeHtml(attachment.mimeType || "Unknown type")} · ${attachmentSize}</p>
                  </div>
                </div>
                ${attachment.objectUrl ? `<p class="entry-export-attachment-link">Local preview: <a href="${previewUrl}" target="_blank" rel="noreferrer">${attachmentTitle}</a></p>` : ""}
                ${
                  isImage
                    ? `<img class="entry-export-attachment-preview" src="${previewUrl}" alt="${attachmentTitle}" />`
                    : isPdf
                      ? `<object class="entry-export-attachment-preview" data="${previewUrl}" type="application/pdf">
                          <p>PDF preview unavailable in this browser.</p>
                        </object>`
                      : `<p class="entry-export-attachment-note">Preview unavailable. Use the notebook attachment list to download this file separately.</p>`
                }
              </article>
            `;
          })
          .join("")}
      </section>
    `
    : "";

  const printStyles = `
    <style>
      @media screen {
        body { background: #f3f4f6; }
      }
      .entry-export-attachments { margin-top: 24px; }
      .entry-export-attachment {
        page-break-inside: avoid;
        border: 1px solid #d7dde7;
        border-radius: 12px;
        padding: 14px;
        margin: 14px 0;
        background: #fff;
      }
      .entry-export-attachment-header h3 {
        margin: 0;
        font-size: 15px;
      }
      .entry-export-attachment-header p,
      .entry-export-attachment-link,
      .entry-export-attachment-note {
        margin: 6px 0 0;
        font-size: 11px;
        color: #555;
      }
      .entry-export-attachment-preview {
        display: block;
        margin-top: 10px;
        max-width: 100%;
        max-height: 720px;
        width: 100%;
        border: 1px solid #e3e7ef;
        border-radius: 10px;
        background: #fafafa;
      }
      object.entry-export-attachment-preview {
        height: 720px;
      }
    </style>
  `;

  return html.includes("</head>")
    ? html.replace("</head>", `${printStyles}</head>`).replace("</body>", `${attachmentMarkup}</body>`)
    : `${printStyles}${html}${attachmentMarkup}`;
}

async function fetchSlackNotebookResource(
  url: string,
  authToken: string
) {
  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${authToken}`
    }
  });
  if (!response.ok) {
    throw new Error(`Notebook export request failed (${response.status} ${response.statusText}) for ${url}`);
  }
  return response;
}

async function buildNotebookAttachmentPreview(
  apiBaseUrl: string,
  authToken: string,
  attachment: NotebookAttachment
): Promise<NotebookAttachmentPreview> {
  const mimeType = String(attachment.mimeType ?? "").trim().toLowerCase();
  const isPreviewable = mimeType.startsWith("image/") || mimeType === "application/pdf";
  if (!isPreviewable) {
    return { ...attachment, objectUrl: null };
  }
  try {
    const response = await fetchSlackNotebookResource(new URL(attachment.fileUrl, apiBaseUrl).toString(), authToken);
    const buffer = Buffer.from(await response.arrayBuffer());
    return {
      ...attachment,
      objectUrl: `data:${mimeType || "application/octet-stream"};base64,${buffer.toString("base64")}`
    };
  } catch {
    return { ...attachment, objectUrl: null };
  }
}

async function buildNotebookEntryPrintableHtml(authToken: string, entryId: number) {
  const apiBaseUrl = getSlackLabbookApiBaseUrl();
  const htmlResponse = await fetchSlackNotebookResource(`${apiBaseUrl}/api/entries/${entryId}/export/html`, authToken);
  const rawHtml = await htmlResponse.text();
  const attachmentsResponse = await fetchSlackNotebookResource(`${apiBaseUrl}/api/entries/${entryId}/attachments`, authToken);
  const attachments = (await attachmentsResponse.json()) as NotebookAttachment[];
  const attachmentPreviews = await Promise.all(
    attachments.map((attachment) => buildNotebookAttachmentPreview(apiBaseUrl, authToken, attachment))
  );
  const htmlWithBaseHref = injectPrintableBaseHref(rawHtml, apiBaseUrl);
  return buildPrintableEntryHtml(htmlWithBaseHref, attachmentPreviews);
}

async function loadSlackPdfRenderer() {
  const candidates = [
    path.join(projectRootDir, "server", "node_modules", "playwright", "index.mjs"),
    path.join(projectRootDir, "client", "node_modules", "playwright", "index.mjs")
  ];
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    const imported = await import(pathToFileURL(candidate).href);
    const playwright = (imported.default ?? imported) as { chromium?: { launch: (options?: Record<string, unknown>) => Promise<any> } };
    if (playwright.chromium) {
      return playwright.chromium;
    }
  }
  throw new Error("Playwright is not installed, so Slack cannot render notebook PDFs.");
}

async function renderSlackNotebookPdf(authToken: string, entryId: number, fileName: string) {
  const chromium = await loadSlackPdfRenderer();
  const apiBaseUrl = getSlackLabbookApiBaseUrl();
  const html = await buildNotebookEntryPrintableHtml(authToken, entryId);
  const tempFilePath = path.join(os.tmpdir(), `labbook-slack-${crypto.randomUUID()}.pdf`);
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const apiOrigin = new URL(apiBaseUrl).origin;
    await page.route("**/*", async (route: any) => {
      const requestUrl = route.request().url();
      if (requestUrl.startsWith(apiOrigin)) {
        const headers = {
          ...route.request().headers(),
          authorization: `Bearer ${authToken}`
        };
        await route.continue({ headers });
        return;
      }
      await route.continue();
    });
    await page.setContent(html, { waitUntil: "networkidle" });
    await page.emulateMedia({ media: "screen" });
    await page.pdf({
      path: tempFilePath,
      format: "Letter",
      printBackground: true,
      preferCSSPageSize: true,
      margin: {
        top: "0.5in",
        right: "0.5in",
        bottom: "0.5in",
        left: "0.5in"
      }
    });
    return {
      filePath: tempFilePath,
      fileName
    };
  } finally {
    await browser.close();
  }
}

function buildSlackUploadName(request: SlackFileUploadRequest, fallbackPath: string | null) {
  const title = String(request.title ?? "").trim();
  if (title) return title;
  const filename = String(request.filename ?? "").trim();
  if (filename) return filename;
  if (fallbackPath) return path.basename(fallbackPath);
  return "labbook-file";
}

async function uploadSlackFiles(
  web: WebClient,
  channelId: string,
  threadTs: string | null,
  workspaceDir: string,
  requests: SlackFileUploadRequest[],
  authToken: string
) {
  const uploaded: string[] = [];
  const failures: string[] = [];

  for (const request of requests) {
    let generatedFilePath: string | null = null;
    const resolvedPath = request.path ? resolveSlackUploadPath(workspaceDir, request.path) : null;
    const hasInlineContent = typeof request.content === "string" && request.content.length > 0;
    if (!resolvedPath && !hasInlineContent) {
      failures.push(`Skipped "${buildSlackUploadName(request, null)}" because it had neither path nor content.`);
      continue;
    }

    try {
      const notebookEntryId = extractNotebookEntryPdfId(request);
      const generatedNotebookPdf =
        notebookEntryId != null
          ? await renderSlackNotebookPdf(authToken, notebookEntryId, buildSlackUploadName(request, resolvedPath))
          : null;
      generatedFilePath = generatedNotebookPdf?.filePath ?? null;
      const uploadPath = generatedNotebookPdf?.filePath ?? resolvedPath;
      const filename = generatedNotebookPdf?.fileName ?? buildSlackUploadName(request, resolvedPath);
      const uploadArgs: Record<string, unknown> = {
        channel_id: channelId,
        thread_ts: threadTs ?? undefined,
        filename,
        title: filename,
        initial_comment: String(request.comment ?? "").trim() || undefined,
        alt_text: String(request.altText ?? "").trim() || undefined
      };
      if (uploadPath) {
        uploadArgs.file = fs.createReadStream(uploadPath);
      } else {
        uploadArgs.content = String(request.content ?? "");
      }
      await web.files.uploadV2(uploadArgs as unknown as Parameters<WebClient["files"]["uploadV2"]>[0]);
      uploaded.push(filename);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      failures.push(`Failed to upload "${buildSlackUploadName(request, resolvedPath)}": ${message}`);
    } finally {
      if (generatedFilePath) {
        try {
          fs.unlinkSync(generatedFilePath);
        } catch {
          // Temporary Slack export cleanup is best effort.
        }
      }
    }
  }

  return { uploaded, failures };
}

function buildConversation(eventType: string, channelId: string, messageTs: string, threadTs: string | null): SlackConversation {
  if (eventType === "message") {
    return {
      id: 0,
      key: `dm:${channelId}`,
      replyThreadTs: null
    };
  }
  const rootThreadTs = threadTs || messageTs;
  return {
    id: 0,
    key: `thread:${rootThreadTs}`,
    replyThreadTs: rootThreadTs
  };
}

async function claimSlackEvent(db: Database, eventId: string, teamId: string) {
  const now = new Date().toISOString();
  const result = await db.run(
    "INSERT OR IGNORE INTO slack_event_receipts (event_id, team_id, created_at) VALUES (?, ?, ?)",
    eventId,
    teamId || null,
    now
  );
  return Number(result.changes ?? 0) > 0;
}

async function getOrCreateConversation(
  db: Database,
  teamId: string,
  channelId: string,
  conversationKey: string,
  rootThreadTs: string | null
) {
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO slack_conversations (team_id, channel_id, conversation_key, root_thread_ts, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(team_id, channel_id, conversation_key)
     DO UPDATE SET
       root_thread_ts = COALESCE(slack_conversations.root_thread_ts, excluded.root_thread_ts),
       updated_at = excluded.updated_at`,
    teamId,
    channelId,
    conversationKey,
    rootThreadTs,
    now,
    now
  );
  const row = await db.get<{ id: number }>(
    "SELECT id FROM slack_conversations WHERE team_id = ? AND channel_id = ? AND conversation_key = ?",
    teamId,
    channelId,
    conversationKey
  );
  if (!row) {
    throw new Error("Failed to load Slack conversation state.");
  }
  return row.id;
}

async function appendConversationMessage(
  db: Database,
  conversationId: number,
  role: "user" | "assistant",
  content: string,
  slackUserId: string | null,
  slackMessageTs: string | null
) {
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO slack_conversation_messages
       (conversation_id, role, content, slack_user_id, slack_message_ts, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    conversationId,
    role,
    content,
    slackUserId,
    slackMessageTs,
    now
  );
}

async function updateConversationActivity(
  db: Database,
  conversationId: number,
  direction: "inbound" | "outbound",
  messageTs: string | null
) {
  const now = new Date().toISOString();
  if (direction === "inbound") {
    await db.run(
      "UPDATE slack_conversations SET last_inbound_message_ts = ?, updated_at = ? WHERE id = ?",
      messageTs,
      now,
      conversationId
    );
    return;
  }
  await db.run(
    "UPDATE slack_conversations SET last_outbound_message_ts = ?, updated_at = ? WHERE id = ?",
    messageTs,
    now,
    conversationId
  );
}

async function listConversationMessages(db: Database, conversationId: number, limit: number): Promise<SlackConversationMessage[]> {
  const rows = await db.all<Array<{ role: string; content: string }>>(
    `SELECT role, content
     FROM slack_conversation_messages
     WHERE conversation_id = ?
     ORDER BY id DESC
     LIMIT ?`,
    conversationId,
    limit
  );
  return rows
    .reverse()
    .map(
      (row): SlackConversationMessage => ({
        role: row.role === "assistant" ? "assistant" : "user",
        content: String(row.content ?? "").trim()
      })
    )
    .filter((row) => row.content.length > 0);
}

async function upsertSlackUserLink(
  db: Database,
  teamId: string,
  slackUserId: string,
  labbookUserId: number,
  slackEmail: string | null
) {
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO slack_user_links
       (team_id, slack_user_id, labbook_user_id, slack_email, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(team_id, slack_user_id)
     DO UPDATE SET
       labbook_user_id = excluded.labbook_user_id,
       slack_email = excluded.slack_email,
       updated_at = excluded.updated_at`,
    teamId,
    slackUserId,
    labbookUserId,
    slackEmail,
    now,
    now
  );
}

async function resolveLinkedUser(
  db: Database,
  web: WebClient,
  deps: SlackBotDependencies,
  config: SlackBotConfig,
  teamId: string,
  slackUserId: string
): Promise<SlackBridgeUser | null> {
  const linked = await db.get<SlackBridgeUser>(
    `SELECT users.id, users.email, users.name, users.role
     FROM slack_user_links
     JOIN users ON users.id = slack_user_links.labbook_user_id
     WHERE slack_user_links.team_id = ? AND slack_user_links.slack_user_id = ?`,
    teamId,
    slackUserId
  );
  if (linked) {
    return linked;
  }
  if (!config.autoLinkByEmail) {
    return null;
  }

  const info = await web.users.info({ user: slackUserId });
  const profile = asRecord(asRecord(info.user)?.profile);
  const email = deps.normalizeEmailAddress(asString(profile?.email));
  if (!email) {
    return null;
  }
  const user = await db.get<SlackBridgeUser>(
    `SELECT DISTINCT users.id, users.email, users.name, users.role
     FROM users
     LEFT JOIN user_email_aliases ON user_email_aliases.user_id = users.id
     WHERE lower(users.email) = ? OR lower(user_email_aliases.email) = ?
     LIMIT 1`,
    email,
    email
  );
  if (!user) {
    return null;
  }
  await upsertSlackUserLink(db, teamId, slackUserId, user.id, email);
  return user;
}

async function postReply(web: WebClient, channelId: string, replyThreadTs: string | null, text: string) {
  return web.chat.postMessage({
    channel: channelId,
    text: truncateSlackText(text),
    thread_ts: replyThreadTs ?? undefined,
    unfurl_links: false,
    unfurl_media: false
  });
}

function stripBotMention(text: string, botUserId: string) {
  if (!botUserId) return text.trim();
  const escaped = botUserId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.replace(new RegExp(`<@${escaped}>`, "g"), " ").replace(/\s+/g, " ").trim();
}

function makeFallbackEventId(teamId: string, channelId: string, messageTs: string) {
  return `slack:${teamId}:${channelId}:${messageTs}`;
}

async function handleSlackEvent(
  body: Record<string, unknown>,
  web: WebClient,
  deps: SlackBotDependencies,
  config: SlackBotConfig,
  botUserId: string
) {
  const event = asRecord(body.event);
  if (!event) return;

  const eventType = asString(event.type);
  const channelId = asString(event.channel);
  const slackUserId = asString(event.user);
  const messageTs = asString(event.ts);
  const threadTs = asString(event.thread_ts) || null;
  const channelType = asString(event.channel_type);
  const teamId = asString(body.team_id);
  const eventId = asString(body.event_id) || makeFallbackEventId(teamId, channelId, messageTs);
  const subtype = asString(event.subtype);
  const botId = asString(event.bot_id);
  const isDirectMessage = eventType === "message" && (channelType === "im" || channelId.startsWith("D"));

  if (!channelId || !slackUserId || !messageTs || !teamId) return;
  if (config.allowedTeamId && config.allowedTeamId !== teamId) return;
  if (!isDirectMessage && config.allowedChannelIds.size > 0 && !config.allowedChannelIds.has(channelId)) return;
  if (slackUserId === botUserId || botId || subtype) return;
  if (!(eventType === "app_mention" || isDirectMessage)) return;

  const db = await deps.getDb();
  const claimed = await claimSlackEvent(db, eventId, teamId);
  if (!claimed) return;

  const user = await resolveLinkedUser(db, web, deps, config, teamId, slackUserId);
  const conversation = buildConversation(eventType, channelId, messageTs, threadTs);
  const conversationId = await getOrCreateConversation(
    db,
    teamId,
    channelId,
    conversation.key,
    conversation.replyThreadTs
  );

  if (!user) {
    const noLinkText = config.autoLinkByEmail
      ? "I couldn't map your Slack account to a Labbook user. Make sure your Slack email matches an existing Labbook account, or add a manual link in the database."
      : "I couldn't map your Slack account to a Labbook user. Add a row to `slack_user_links` or enable `SLACK_AUTO_LINK_BY_EMAIL=1`.";
    const reply = await postReply(web, channelId, conversation.replyThreadTs, noLinkText);
    await appendConversationMessage(db, conversationId, "assistant", noLinkText, botUserId || null, asString(reply.ts) || null);
    await updateConversationActivity(db, conversationId, "outbound", asString(reply.ts) || null);
    return;
  }

  const rawText = asString(event.text);
  const userText = eventType === "app_mention" ? stripBotMention(rawText, botUserId) : rawText.trim();
  const normalizedUserText = userText.trim();
  if (!normalizedUserText) {
    const emptyPromptText = "Send a message after the mention so I have something to run.";
    const reply = await postReply(web, channelId, conversation.replyThreadTs, emptyPromptText);
    await appendConversationMessage(db, conversationId, "assistant", emptyPromptText, botUserId || null, asString(reply.ts) || null);
    await updateConversationActivity(db, conversationId, "outbound", asString(reply.ts) || null);
    return;
  }

  await appendConversationMessage(db, conversationId, "user", normalizedUserText, slackUserId, messageTs);
  await updateConversationActivity(db, conversationId, "inbound", messageTs);
  const messages = await listConversationMessages(db, conversationId, config.historyLimit);

  const progressTimer = setTimeout(() => {
    void (async () => {
      const progressText = `I’m still working on your initial prompt. I expect to take ${formatSlackEstimatedTime(
        Math.max(0, SLACK_AGENT_TURN_TIMEOUT_MS - SLACK_PROGRESS_PING_DELAY_MS)
      )} to get back to you.`;
      try {
        const reply = await postReply(web, channelId, conversation.replyThreadTs, progressText);
        await appendConversationMessage(db, conversationId, "assistant", progressText, botUserId || null, asString(reply.ts) || null);
        await updateConversationActivity(db, conversationId, "outbound", asString(reply.ts) || null);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error("[slack] progress ping failed", {
          teamId,
          channelId,
          slackUserId,
          conversationKey: conversation.key,
          error: message
        });
      }
    })();
  }, SLACK_PROGRESS_PING_DELAY_MS);

  try {
    const slackPrompt = [
      normalizedUserText,
      "",
      "Slack file delivery rules:",
      "If the user wants files sent to Slack, append exactly one hidden HTML comment to the end of your final reply in this format:",
      '<!-- LABBOOK_SLACK_FILES: [{"path":"relative/path/from/workspace","title":"Optional title","comment":"Optional Slack comment"},{"filename":"report.txt","content":"Generated text","comment":"Optional Slack comment"}] -->',
      "Use `path` for files that already exist in the agent workspace and `content` for small generated text files.",
      "Keep the visible reply concise and do not mention the hidden comment."
    ].join("\n");
    const result = await runAgentChatTurn(db, user, slackPrompt, {
      messages,
      agentToken: deps.createAgentTokenForUser(user)
    });
    clearTimeout(progressTimer);
    const { content: visibleContent, files } = extractSlackFileUploadRequests(result.content);
    const replyText = visibleContent || (files.length > 0 ? `Shared ${files.length} file${files.length === 1 ? "" : "s"} from BenchOS.` : result.content);
    const reply = await postReply(web, channelId, conversation.replyThreadTs, replyText);
    if (files.length > 0) {
      const workspaceDir = getUserAgentPaths(user.id).workspaceDir;
      const uploadResult = await uploadSlackFiles(
        web,
        channelId,
        asString(reply.ts) || conversation.replyThreadTs,
        workspaceDir,
        files,
        deps.createAgentTokenForUser(user)
      );
      if (uploadResult.failures.length > 0) {
        const failureText = ["Some Slack file uploads failed:", ...uploadResult.failures.map((item) => `- ${item}`)].join("\n");
        const failureReply = await postReply(web, channelId, conversation.replyThreadTs, failureText);
        await appendConversationMessage(db, conversationId, "assistant", failureText, botUserId || null, asString(failureReply.ts) || null);
        await updateConversationActivity(db, conversationId, "outbound", asString(failureReply.ts) || null);
      }
    }
    await appendConversationMessage(db, conversationId, "assistant", replyText, botUserId || null, asString(reply.ts) || null);
    await updateConversationActivity(db, conversationId, "outbound", asString(reply.ts) || null);
    await deps.logAudit(db, user, "agent.chat.turn", "agent", null, {
      backend: "slack",
      channelId,
      teamId,
      conversationKey: conversation.key,
      promptChars: normalizedUserText.length,
      messageCount: messages.length
    });
  } catch (error) {
    clearTimeout(progressTimer);
    const message = error instanceof Error ? error.message : "Slack agent request failed.";
    console.error("[slack] agent turn failed", {
      teamId,
      channelId,
      slackUserId,
      conversationKey: conversation.key,
      error: message
    });
    const errorText =
      message === "Agent is currently handling another request. Please retry in a few seconds."
        ? message
        : `Sorry, I couldn’t do that task. Share this error message with your administrator for a fix:\n\n\`${message}\``;
    const reply = await postReply(web, channelId, conversation.replyThreadTs, errorText);
    await appendConversationMessage(db, conversationId, "assistant", errorText, botUserId || null, asString(reply.ts) || null);
    await updateConversationActivity(db, conversationId, "outbound", asString(reply.ts) || null);
  }
}

export async function startSlackBot(deps: SlackBotDependencies) {
  if (slackBotStartPromise) {
    return slackBotStartPromise;
  }

  slackBotStartPromise = (async () => {
    const config = loadSlackConfigFromEnv();
    if (!config?.enabled) {
      return;
    }

    const web = new WebClient(config.botToken);
    const auth = await web.auth.test();
    const botUserId = asString(auth.user_id);
    if (!botUserId) {
      throw new Error("Slack auth.test did not return a bot user id.");
    }

    const socket = new ResilientSocketModeClient({
      appToken: config.appToken
    });

    socket.on("slack_event", async (args: unknown) => {
      const payload = asRecord(args);
      const ack = payload?.ack;
      if (typeof ack === "function") {
        await Promise.resolve(ack());
      }
      const body = asRecord(payload?.body);
      if (!body) return;
      void handleSlackEvent(body, web, deps, config, botUserId).catch((error) => {
        const message = error instanceof Error ? error.message : String(error);
        console.error("[slack] event handler failed", message);
      });
    });

    await socket.start();
    console.log(
      `[slack] Socket Mode connected for bot user ${botUserId}${
        config.allowedTeamId ? ` on team ${config.allowedTeamId}` : ""
      }`
    );
  })();

  return slackBotStartPromise;
}
