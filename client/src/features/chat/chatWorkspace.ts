import spinnerCatalog, { type BrailleSpinnerName } from "unicode-animations";

import type { ChatContextTracker, ChatMessage, ChatMessageUi } from "../../api";

export type ChatAttachment = {
  id: string;
  name: string;
  sizeBytes: number;
  file: File;
  previewType: "image" | "pdf" | "sequence" | "text" | "file";
  previewUrl: string | null;
};

export type ChatContextState = {
  tracker: ChatContextTracker | null;
  workspacePath: string;
  selectedFilePath: string | null;
  lastUploadSummary: string | null;
  pendingAttachmentNames: string[];
};

export type ChatRegistrySelection = {
  id: number;
  name: string;
  kind: string;
};

export type ChatUploadIntent = {
  notebookOnly: boolean;
  registryOnly: boolean;
  requestNotebook: boolean;
  requestRegistry: boolean;
  requestBoth: boolean;
  notebookIdHint: number | null;
  registryIdHint: number | null;
};

export type ChatPendingSpinnerOption = {
  id: BrailleSpinnerName;
  label: string;
  family: "Classic braille" | "Grid animation";
  intervalMs: number;
};

export const CHAT_FILE_MAX_BYTES = 500 * 1024 * 1024;
const CHAT_TEXT_FILE_NAME_REGEX = /\.(md|txt|json|csv|ts|tsx|js|jsx|py|go|sh|yaml|yml|toml|xml|html|css|sql|log)$/i;
export const CHAT_DNA_FILE_EXTENSIONS = [
  ".dna",
  ".gb",
  ".gbk",
  ".genbank",
  ".gbff",
  ".ape",
  ".fa",
  ".fasta",
  ".fas",
  ".fna",
  ".ffn",
  ".faa",
  ".frn",
  ".seq",
  ".ab1",
  ".abi",
  ".scf",
  ".fastq",
  ".fq",
  ".sam",
  ".bam",
  ".cram",
  ".vcf",
  ".gff",
  ".gff3",
  ".gtf",
  ".bed",
  ".2bit",
  ".sbn",
  ".sbk",
  ".xdna",
  ".embl"
];
export const CHAT_BINARY_DNA_FILE_EXTENSIONS = [
  ".ab1",
  ".abi",
  ".scf",
  ".bam",
  ".cram",
  ".2bit",
  ".sbn",
  ".sbk",
  ".dna",
  ".xdna",
  ".ape"
];
const CHAT_SEQUENCE_FILE_NAME_REGEX = new RegExp(
  `(${CHAT_DNA_FILE_EXTENSIONS.map((extension) => extension.replace(".", "\\.")).join("|")})$`,
  "i"
);
const CHAT_BINARY_FILE_NAME_REGEX = /\.(pdf|zip|res)$/i;
const CHAT_IMAGE_FILE_NAME_REGEX = /\.(png|jpe?g|gif|webp|svg|bmp|tiff?)$/i;

export const CHAT_SANDBOX_UPLOAD_DIR_NAME = "Uploaded Files";
export const CHAT_PENDING_SPINNER_NAME = "helix";
export const CHAT_PENDING_ARIA_LABEL = "BenchOS is thinking";
export const CHAT_PENDING_SPINNER_OPTIONS: ChatPendingSpinnerOption[] = [
  { id: "braille", label: "Braille", family: "Classic braille", intervalMs: spinnerCatalog.braille.interval },
  { id: "braillewave", label: "Braille Wave", family: "Classic braille", intervalMs: spinnerCatalog.braillewave.interval },
  { id: "dna", label: "DNA", family: "Classic braille", intervalMs: spinnerCatalog.dna.interval },
  { id: "scan", label: "Scan", family: "Grid animation", intervalMs: spinnerCatalog.scan.interval },
  { id: "rain", label: "Rain", family: "Grid animation", intervalMs: spinnerCatalog.rain.interval },
  { id: "scanline", label: "Scanline", family: "Grid animation", intervalMs: spinnerCatalog.scanline.interval },
  { id: "pulse", label: "Pulse", family: "Grid animation", intervalMs: spinnerCatalog.pulse.interval },
  { id: "snake", label: "Snake", family: "Grid animation", intervalMs: spinnerCatalog.snake.interval },
  { id: "sparkle", label: "Sparkle", family: "Grid animation", intervalMs: spinnerCatalog.sparkle.interval },
  { id: "cascade", label: "Cascade", family: "Grid animation", intervalMs: spinnerCatalog.cascade.interval },
  { id: "columns", label: "Columns", family: "Grid animation", intervalMs: spinnerCatalog.columns.interval },
  { id: "orbit", label: "Orbit", family: "Grid animation", intervalMs: spinnerCatalog.orbit.interval },
  { id: "breathe", label: "Breathe", family: "Grid animation", intervalMs: spinnerCatalog.breathe.interval },
  { id: "waverows", label: "Wave Rows", family: "Grid animation", intervalMs: spinnerCatalog.waverows.interval },
  { id: "checkerboard", label: "Checkerboard", family: "Grid animation", intervalMs: spinnerCatalog.checkerboard.interval },
  { id: "helix", label: "Helix", family: "Grid animation", intervalMs: spinnerCatalog.helix.interval },
  { id: "fillsweep", label: "Fill Sweep", family: "Grid animation", intervalMs: spinnerCatalog.fillsweep.interval },
  { id: "diagswipe", label: "Diagonal Swipe", family: "Grid animation", intervalMs: spinnerCatalog.diagswipe.interval }
];
export const CHAT_FILE_INPUT_ACCEPT = [
  ...CHAT_DNA_FILE_EXTENSIONS,
  ".pdf",
  ".zip",
  ".res",
  ".md",
  ".txt",
  ".json",
  ".csv",
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".py",
  ".go",
  ".sh",
  ".yaml",
  ".yml",
  ".toml",
  ".xml",
  ".html",
  ".css",
  ".sql",
  ".log",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".svg",
  ".bmp",
  ".tif",
  ".tiff"
].join(",");

export const DEFAULT_CHAT_MESSAGES: ChatMessage[] = [{ role: "assistant", content: "What do you want to do today?" }];

export function getNextGlobalChatboxMode(mode: "closed" | "minimized" | "open") {
  return mode === "open" ? "closed" : "open";
}

function stripPendingChatUi(ui?: ChatMessageUi | null) {
  if (!ui) return null;
  const nextUi: ChatMessageUi = {};
  if (Array.isArray(ui.actions) && ui.actions.length > 0) {
    nextUi.actions = ui.actions;
  }
  if (Array.isArray(ui.artifacts) && ui.artifacts.length > 0) {
    nextUi.artifacts = ui.artifacts;
  }
  return nextUi.actions || nextUi.artifacts ? nextUi : null;
}

export function isChatPendingSpinnerName(value: string | null | undefined): value is BrailleSpinnerName {
  if (!value) return false;
  return value in spinnerCatalog;
}

export function resolveChatPendingSpinnerName(value: string | null | undefined): BrailleSpinnerName {
  return isChatPendingSpinnerName(value) ? value : CHAT_PENDING_SPINNER_NAME;
}

export function createPendingAssistantMessage(spinnerName: BrailleSpinnerName = CHAT_PENDING_SPINNER_NAME): ChatMessage {
  return {
    role: "assistant",
    content: "",
    ui: {
      pending: {
        spinnerName,
        ariaLabel: CHAT_PENDING_ARIA_LABEL
      }
    }
  };
}

export function isPendingAssistantMessage(message: ChatMessage | null | undefined) {
  if (!message || message.role !== "assistant") return false;
  if (message.ui?.pending) return true;
  return message.content === "Thinking...";
}

export function appendAssistantStreamDelta(message: ChatMessage | null | undefined, delta: string): ChatMessage {
  if (!message || message.role !== "assistant") {
    return { role: "assistant", content: delta };
  }
  const baseContent = isPendingAssistantMessage(message) ? "" : message.content;
  return {
    ...message,
    content: `${baseContent}${delta}`,
    ui: stripPendingChatUi(message.ui)
  };
}

export function finalizeAssistantStreamMessage(
  currentMessage: ChatMessage | null | undefined,
  finalMessage: ChatMessage
): ChatMessage {
  return {
    ...finalMessage,
    content: finalMessage.content || currentMessage?.content || ""
  };
}

export function joinSandboxPath(basePath: string, name: string) {
  const normalizedBase = (basePath || ".").replace(/\/+$/, "");
  if (!normalizedBase || normalizedBase === ".") return name;
  return `${normalizedBase}/${name}`;
}

export function getParentSandboxPath(pathValue: string) {
  const normalized = (pathValue || ".").replace(/^\/+|\/+$/g, "");
  if (!normalized || normalized === ".") return ".";
  const parts = normalized.split("/");
  parts.pop();
  return parts.length > 0 ? parts.join("/") : ".";
}

export function formatFileBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${Math.max(0, Math.round(bytes || 0))} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unitIndex]}`;
}

export function isLikelyTextFile(file: File) {
  const mime = file.type.toLowerCase();
  return (
    mime.startsWith("text/") ||
    mime.includes("json") ||
    mime.includes("xml") ||
    mime.includes("javascript") ||
    CHAT_TEXT_FILE_NAME_REGEX.test(file.name)
  );
}

export function isSupportedChatAttachmentFile(file: File) {
  if (isLikelyTextFile(file)) return true;
  const mime = file.type.toLowerCase();
  if (mime === "application/pdf" || mime.startsWith("image/")) return true;
  return (
    CHAT_SEQUENCE_FILE_NAME_REGEX.test(file.name) ||
    CHAT_BINARY_FILE_NAME_REGEX.test(file.name) ||
    CHAT_IMAGE_FILE_NAME_REGEX.test(file.name)
  );
}

export function getChatAttachmentPreviewType(file: File): ChatAttachment["previewType"] {
  const mime = file.type.toLowerCase();
  if (mime.startsWith("image/") || CHAT_IMAGE_FILE_NAME_REGEX.test(file.name)) return "image";
  if (mime === "application/pdf" || /\.pdf$/i.test(file.name)) return "pdf";
  if (CHAT_SEQUENCE_FILE_NAME_REGEX.test(file.name)) return "sequence";
  if (isLikelyTextFile(file)) return "text";
  return "file";
}

export function getChatAttachmentPlaceholderLabel(attachment: ChatAttachment) {
  if (attachment.previewType === "pdf") return "PDF";
  if (attachment.previewType === "sequence") return "SEQ";
  if (attachment.previewType === "text") return "TEXT";
  const ext = getLowerFileExtension(attachment.name).replace(".", "").toUpperCase();
  return ext || "FILE";
}

export function revokeChatAttachmentPreview(attachment: ChatAttachment) {
  if (attachment.previewType === "image" && attachment.previewUrl) {
    URL.revokeObjectURL(attachment.previewUrl);
  }
}

function getLowerFileExtension(fileName: string) {
  const normalized = fileName.trim().toLowerCase();
  const index = normalized.lastIndexOf(".");
  if (index < 0) return "";
  return normalized.slice(index);
}

export function getChatFileExtension(fileName: string) {
  return getLowerFileExtension(fileName);
}

export function isBinaryDnaChatFileName(fileName: string) {
  return CHAT_BINARY_DNA_FILE_EXTENSIONS.includes(getLowerFileExtension(fileName));
}

function isPlasmidLikeKind(kind: string | null | undefined) {
  if (!kind) return false;
  return /plasmid|expression/i.test(kind);
}

function shouldMirrorChatFileToRegistry(file: File, registryKind: string | null | undefined) {
  const ext = getLowerFileExtension(file.name);
  if (CHAT_DNA_FILE_EXTENSIONS.includes(ext)) return true;
  if (CHAT_SEQUENCE_FILE_NAME_REGEX.test(file.name)) return true;
  if (ext === ".pdf" && (isPlasmidLikeKind(registryKind) || /paper/i.test(registryKind ?? ""))) return true;
  return false;
}

function shouldMirrorChatFileToNotebook(file: File) {
  if (file.type.toLowerCase().startsWith("image/")) return true;
  const ext = getLowerFileExtension(file.name);
  if (ext === ".pdf") return true;
  return isLikelyTextFile(file);
}

export function parseChatUploadIntent(message: string): ChatUploadIntent {
  const normalized = message.toLowerCase();
  const notebookMatch = message.match(/\b(?:entry|notebook)\s*#?\s*(\d+)\b/i);
  const registryMatch = message.match(/\bregistry\s*#?\s*(\d+)\b/i);
  const requestNotebook = /\b(?:notebook|lab book|entry)\b/i.test(normalized);
  const requestRegistry = /\b(?:registry|plasmid|construct)\b/i.test(normalized);
  const requestBoth = /\bboth\b/i.test(normalized) || (requestNotebook && requestRegistry);
  return {
    notebookOnly: /\b(?:notebook|entry)\s+only\b/i.test(normalized),
    registryOnly: /\bregistry\s+only\b/i.test(normalized),
    requestNotebook,
    requestRegistry,
    requestBoth,
    notebookIdHint: notebookMatch ? Number.parseInt(notebookMatch[1], 10) : null,
    registryIdHint: registryMatch ? Number.parseInt(registryMatch[1], 10) : null
  };
}

export function decideChatAttachmentMirroring(
  file: File,
  options: {
    intent: ChatUploadIntent;
    notebookEntryId: number | null;
    registrySelection: ChatRegistrySelection | null;
  }
) {
  const { intent, notebookEntryId, registrySelection } = options;
  const hasNotebookTarget = Boolean(notebookEntryId);
  const hasRegistryTarget = Boolean(registrySelection?.id);
  const likelyNotebook = shouldMirrorChatFileToNotebook(file);
  const likelyRegistry = shouldMirrorChatFileToRegistry(file, registrySelection?.kind);
  const ext = getLowerFileExtension(file.name);

  let mirrorNotebook = false;
  let mirrorRegistry = false;

  if (intent.notebookOnly) {
    mirrorNotebook = hasNotebookTarget;
  } else if (intent.registryOnly) {
    mirrorRegistry = hasRegistryTarget;
  } else if (intent.requestBoth) {
    mirrorNotebook = hasNotebookTarget;
    mirrorRegistry = hasRegistryTarget;
  } else {
    if (intent.requestNotebook && hasNotebookTarget) {
      mirrorNotebook = true;
    }
    if (intent.requestRegistry && hasRegistryTarget) {
      mirrorRegistry = true;
    }
    if (!mirrorNotebook && !mirrorRegistry) {
      mirrorNotebook = likelyNotebook && hasNotebookTarget;
      mirrorRegistry = likelyRegistry && hasRegistryTarget;
      if (!mirrorNotebook && !mirrorRegistry && ext === ".pdf" && hasNotebookTarget && hasRegistryTarget) {
        mirrorNotebook = true;
        mirrorRegistry = true;
      }
    }
  }

  return { mirrorNotebook, mirrorRegistry };
}
