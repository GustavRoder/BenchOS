import path from "node:path";
import { z } from "zod";

export const chatMessageActionUiSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  value: z.string().min(1),
  variant: z.enum(["primary", "secondary", "danger"]).optional()
});

export const chatMessageArtifactUiSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(["image", "file"]),
  path: z.string().min(1),
  label: z.string().min(1),
  mimeType: z.string().optional().nullable()
});

export const chatMessageUiSchema = z.object({
  actions: z.array(chatMessageActionUiSchema).optional(),
  artifacts: z.array(chatMessageArtifactUiSchema).optional()
});

export type ChatMessageActionUi = z.infer<typeof chatMessageActionUiSchema>;
export type ChatMessageArtifactUi = z.infer<typeof chatMessageArtifactUiSchema>;
export type ChatMessageUi = z.infer<typeof chatMessageUiSchema>;

type DeriveChatMessageUiOptions = {
  includeChoiceActions?: boolean;
  includePromptActions?: boolean;
};

const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"]);
const FILE_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".svg",
  ".pdf",
  ".csv",
  ".tsv",
  ".txt",
  ".json",
  ".md"
]);
const MIME_TYPES_BY_EXTENSION: Record<string, string> = {
  ".csv": "text/csv",
  ".gif": "image/gif",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".json": "application/json",
  ".md": "text/markdown",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".tsv": "text/tab-separated-values",
  ".txt": "text/plain",
  ".webp": "image/webp"
};

function normalizeActionLabel(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return trimmed;
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function stripInlineMarkdown(value: string) {
  return value
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/_([^_]+)_/g, "$1")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeChoiceActionText(value: string) {
  return stripInlineMarkdown(value)
    .replace(/\s*,?\s*(?:and\/or|and|or)\s*$/i, "")
    .replace(/[,:;.\s]+$/g, "")
    .trim();
}

function dedupeActions(actions: ChatMessageActionUi[]) {
  const seen = new Set<string>();
  const deduped: ChatMessageActionUi[] = [];
  for (const action of actions) {
    const key = `${action.label.toLowerCase()}::${action.value.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(action);
  }
  return deduped;
}

function dedupeArtifacts(artifacts: ChatMessageArtifactUi[]) {
  const seen = new Set<string>();
  const deduped: ChatMessageArtifactUi[] = [];
  for (const artifact of artifacts) {
    const key = `${artifact.kind}::${artifact.path}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(artifact);
  }
  return deduped;
}

export function parseChatMessageUi(value: unknown) {
  const parsed = chatMessageUiSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function combineChatMessageUi(...layers: Array<ChatMessageUi | null | undefined>) {
  let actions: ChatMessageActionUi[] = [];
  const artifacts: ChatMessageArtifactUi[] = [];

  for (const layer of layers) {
    if (!layer) continue;
    if (Array.isArray(layer.actions) && layer.actions.length > 0) {
      actions = dedupeActions(layer.actions);
    }
    if (Array.isArray(layer.artifacts) && layer.artifacts.length > 0) {
      artifacts.push(...layer.artifacts);
    }
  }

  const dedupedArtifacts = dedupeArtifacts(artifacts);
  if (actions.length === 0 && dedupedArtifacts.length === 0) return null;
  const ui: ChatMessageUi = {};
  if (actions.length > 0) {
    ui.actions = actions;
  }
  if (dedupedArtifacts.length > 0) {
    ui.artifacts = dedupedArtifacts;
  }
  return ui;
}

function sanitizeTokenPath(rawValue: string, allowBareFile = false) {
  const trimmed = rawValue
    .trim()
    .replace(/^[`"'(<\[]+/, "")
    .replace(/[`"')>\],;:.!?]+$/, "");
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return null;

  let normalized = trimmed.replace(/\\/g, "/");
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
  } else if (!allowBareFile && !normalized.includes("/")) {
    return null;
  }

  const collapsed = path.posix.normalize(normalized).replace(/^\/+/, "");
  if (!collapsed || collapsed === "." || collapsed === ".." || collapsed.startsWith("../")) {
    return null;
  }
  const extension = path.posix.extname(collapsed).toLowerCase();
  if (!FILE_EXTENSIONS.has(extension)) return null;
  return collapsed;
}

function buildArtifact(pathValue: string, index: number): ChatMessageArtifactUi {
  const extension = path.posix.extname(pathValue).toLowerCase();
  const fileName = path.posix.basename(pathValue);
  const kind = IMAGE_EXTENSIONS.has(extension) ? "image" : "file";
  return {
    id: `artifact-${index}-${fileName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
    kind,
    path: pathValue,
    label: fileName,
    mimeType: MIME_TYPES_BY_EXTENSION[extension] ?? null
  };
}

function extractArtifactsFromContent(content: string) {
  const matches: string[] = [];

  for (const match of content.matchAll(/`([^`\n]+)`/g)) {
    const candidate = sanitizeTokenPath(match[1], true);
    if (candidate) {
      matches.push(candidate);
    }
  }

  for (const match of content.matchAll(/(?:^|[\s(>])((?:\/workspace\/|workspace\/|\.\/|[A-Za-z0-9._-]+\/)[^\s`"'()<>\]]+\.[A-Za-z0-9]+)(?=$|[\s).,;:!?])/g)) {
    const candidate = sanitizeTokenPath(match[1], false);
    if (candidate) {
      matches.push(candidate);
    }
  }

  return dedupeArtifacts(matches.map((candidate, index) => buildArtifact(candidate, index))).slice(0, 4);
}

function extractExplicitCommandActions(content: string): ChatMessageActionUi[] {
  const commands = new Map<string, string>();
  for (const match of content.matchAll(/\b(confirm|cancel|approve|deny|reject)\s+([a-z0-9-]{2,})\b/gi)) {
    const verb = match[1].toLowerCase();
    commands.set(verb, `${match[1]} ${match[2]}`);
  }

  const actions: ChatMessageActionUi[] = [];
  const cancelCommand = commands.get("cancel");
  const confirmCommand = commands.get("confirm");
  if (confirmCommand && cancelCommand) {
    actions.push(
      { id: "confirm", label: "Confirm", value: confirmCommand, variant: "primary" },
      { id: "cancel", label: "Cancel", value: cancelCommand, variant: "secondary" }
    );
  }

  const approveCommand = commands.get("approve");
  const denyCommand = commands.get("deny") ?? commands.get("reject");
  if (approveCommand && denyCommand) {
    actions.push(
      { id: "approve", label: "Approve", value: approveCommand, variant: "primary" },
      { id: "deny", label: commands.get("deny") ? "Deny" : "Reject", value: denyCommand, variant: "danger" }
    );
  }

  return actions;
}

function extractChoiceActions(content: string): ChatMessageActionUi[] {
  const lines = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  let cueIndex = -1;
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index];
    if (/^(?:[-*]\s+|\d+[.)]\s+|[A-Z][.)]\s+)/.test(line)) {
      continue;
    }
    if (/\b(choose|pick|select|which option|which one)\b/i.test(line)) {
      cueIndex = index;
      break;
    }
    if (!/[:?]\s*$/.test(line)) {
      continue;
    }
    if (/\?$/.test(line) && /\b(choose|pick|select|which|what|how|where|when|who|next)\b/i.test(line)) {
      cueIndex = index;
      break;
    }
    if (
      /\b(if you want|would you like|i can (?:also |now )?(?:generate|create|make|provide|prepare)|available options|next steps?)\b/i.test(
        line
      )
    ) {
      cueIndex = index;
      break;
    }
  }
  if (cueIndex < 0) return [];

  const choices: string[] = [];
  for (let index = cueIndex + 1; index < lines.length; index += 1) {
    const line = lines[index];
    const match = line.match(/^(?:[-*]\s+|\d+[.)]\s+|[A-Z][.)]\s+)(.+)$/);
    if (!match) {
      if (choices.length > 0) break;
      continue;
    }
    const label = normalizeChoiceActionText(match[1]);
    if (label.length === 0 || label.length > 80) continue;
    choices.push(label);
    if (choices.length >= 5) break;
  }

  if (choices.length < 2) return [];
  return dedupeActions(
    choices.map((choice, index) => ({
      id: `choice-${index + 1}`,
      label: choice,
      value: choice,
      variant: "secondary" as const
    }))
  );
}

function isOpenEndedPrompt(content: string) {
  return /\b(what|which|where|when|who|why|how)\b/i.test(content);
}

function isDirectBinaryPrompt(content: string) {
  return /\b(?:should i|shall i|can i|may i)\s+(?:go ahead(?: and)?\s+)?(?:proceed|continue|apply|save|merge|ship|run|rerun|retry|open|close|delete|remove|send|create|make|do that|do this)\b/i.test(
    content
  ) || /\b(?:do you want me to|would you like me to|want me to)\s+(?:go ahead(?: and)?\s+)?(?:proceed|continue|apply|save|merge|ship|run|rerun|retry|open|close|delete|remove|send|create|make|do that|do this)\b/i.test(
    content
  ) || /\bok(?:ay)? to\s+(?:proceed|continue|apply|save|merge|ship|run|rerun|retry|open|close|delete|remove|send|create|make)\b/i.test(
    content
  );
}

function isSyntheticYesNoActionSet(actions: ChatMessageActionUi[] | undefined) {
  if (!Array.isArray(actions) || actions.length !== 2) return false;
  const normalized = actions.map((action) => ({
    label: action.label.trim().toLowerCase(),
    value: action.value.trim().toLowerCase()
  }));
  return (
    normalized[0]?.label === "yes" &&
    normalized[1]?.label === "no" &&
    normalized[0]?.value === "yes" &&
    normalized[1]?.value === "no"
  );
}

function supportsBinaryYesNoActions(content: string) {
  const lower = content.toLowerCase();
  return /\byes\s*(?:\/|or)\s*no\b/.test(lower) || isDirectBinaryPrompt(content);
}

function extractPromptActions(content: string): ChatMessageActionUi[] {
  const lower = content.toLowerCase();
  if (/\bapprove\b/.test(lower) && /\b(deny|reject)\b/.test(lower)) {
    return [
      { id: "approve-generic", label: "Approve", value: "Approve", variant: "primary" as const },
      {
        id: "deny-generic",
        label: /\breject\b/.test(lower) ? "Reject" : "Deny",
        value: /\breject\b/.test(lower) ? "Reject" : "Deny",
        variant: "danger" as const
      }
    ];
  }

  if (/\bconfirm\b/.test(lower) && /\bcancel\b/.test(lower)) {
    return [
      { id: "confirm-generic", label: "Confirm", value: "Confirm", variant: "primary" as const },
      { id: "cancel-generic", label: "Cancel", value: "Cancel", variant: "secondary" as const }
    ];
  }

  if (isOpenEndedPrompt(content)) {
    return [];
  }

  if (/\byes\s*(?:\/|or)\s*no\b/.test(lower) || isDirectBinaryPrompt(content)) {
    return [
      { id: "yes", label: "Yes", value: normalizeActionLabel("yes"), variant: "primary" as const },
      { id: "no", label: "No", value: normalizeActionLabel("no"), variant: "secondary" as const }
    ];
  }

  return [];
}

export function extractEmbeddedChatMessageUi(content: string) {
  const matches = Array.from(content.matchAll(/<!--\s*LABBOOK_UI:\s*([\s\S]*?)\s*-->/gi));
  if (matches.length === 0) {
    return { content, ui: null as ChatMessageUi | null };
  }

  let cleanedContent = content;
  const layers: ChatMessageUi[] = [];
  for (const match of matches) {
    cleanedContent = cleanedContent.replace(match[0], "");
    try {
      const parsed = parseChatMessageUi(JSON.parse(match[1]));
      if (parsed) {
        layers.push(parsed);
      }
    } catch {
      // Ignore malformed inline UI comments and leave only the visible text.
    }
  }

  return {
    content: cleanedContent.replace(/\n{3,}/g, "\n\n").trim(),
    ui: combineChatMessageUi(...layers)
  };
}

export function deriveChatMessageUi(
  role: "user" | "assistant",
  content: string,
  options: DeriveChatMessageUiOptions = {}
): ChatMessageUi | null {
  if (role !== "assistant") return null;
  const explicitActions = extractExplicitCommandActions(content);
  const choiceActions =
    explicitActions.length === 0 && options.includeChoiceActions ? extractChoiceActions(content) : [];
  const promptActions =
    explicitActions.length === 0 && choiceActions.length === 0 && options.includePromptActions
      ? extractPromptActions(content)
      : [];
  const mergedActions = dedupeActions([...explicitActions, ...choiceActions, ...promptActions]).slice(0, 5);
  const artifacts = extractArtifactsFromContent(content);

  const ui: ChatMessageUi = {};
  if (mergedActions.length > 0) {
    ui.actions = mergedActions;
  }
  if (artifacts.length > 0) {
    ui.artifacts = artifacts;
  }
  return ui.actions || ui.artifacts ? ui : null;
}

export function parseStoredChatMessageUi(raw: string | null | undefined) {
  if (!raw) return null;
  try {
    return parseChatMessageUi(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function mergeChatMessageUi(stored: ChatMessageUi | null | undefined, derived: ChatMessageUi | null | undefined) {
  return combineChatMessageUi(stored, derived);
}

export function sanitizeAssistantChatMessageUi(content: string, ui: ChatMessageUi | null | undefined) {
  if (!ui) return null;
  const nextActions =
    isSyntheticYesNoActionSet(ui.actions) && !supportsBinaryYesNoActions(content)
      ? []
      : [...(ui.actions ?? [])];
  const nextArtifacts = [...(ui.artifacts ?? [])];
  if (nextActions.length === 0 && nextArtifacts.length === 0) return null;
  const sanitized: ChatMessageUi = {};
  if (nextActions.length > 0) {
    sanitized.actions = nextActions;
  }
  if (nextArtifacts.length > 0) {
    sanitized.artifacts = nextArtifacts;
  }
  return sanitized;
}
