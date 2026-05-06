import type { ChatMessage } from "../../api";
import type { Attachment, Entry, RegistryItem } from "../../types";

type HandoffEntry = Pick<Entry, "id" | "title" | "project" | "updatedAt" | "createdAt" | "contentHtml" | "tags">;

export type EntryHandoffBundle = {
  entry: HandoffEntry;
  attachments: string[];
};

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function buildWeeklySummaryMarkdown(entries: Entry[], registry: RegistryItem[], now: Date = new Date()) {
  const cutoff = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const recentEntries = entries
    .filter((entry) => {
      const stamp = Date.parse(entry.updatedAt || entry.createdAt || "");
      return Number.isFinite(stamp) && stamp >= cutoff.getTime();
    })
    .sort((a, b) => Date.parse(b.updatedAt || b.createdAt || "") - Date.parse(a.updatedAt || a.createdAt || ""));
  const recentRegistry = registry
    .filter((item) => {
      const stamp = Date.parse(item.createdAt || "");
      return Number.isFinite(stamp) && stamp >= cutoff.getTime();
    })
    .sort((a, b) => Date.parse(b.createdAt || "") - Date.parse(a.createdAt || ""));

  const summaryLines: string[] = [];
  summaryLines.push(`# Weekly Summary (${cutoff.toLocaleDateString()} - ${now.toLocaleDateString()})`);
  summaryLines.push("");
  summaryLines.push(`Generated: ${now.toLocaleString()}`);
  summaryLines.push("");
  summaryLines.push("## Entries");
  summaryLines.push(`Total updated entries: ${recentEntries.length}`);
  summaryLines.push("");
  if (recentEntries.length === 0) {
    summaryLines.push("- No notebook entries updated in the last 7 days.");
  } else {
    recentEntries.forEach((entry) => {
      const tags = entry.tags?.length ? ` [${entry.tags.join(", ")}]` : "";
      summaryLines.push(
        `- ${entry.title || "Untitled"}${tags} (${entry.project || "Unfiled"}) - updated ${new Date(
          entry.updatedAt || entry.createdAt
        ).toLocaleString()}`
      );
    });
  }
  summaryLines.push("");
  summaryLines.push("## Registry");
  summaryLines.push(`New registry items: ${recentRegistry.length}`);
  summaryLines.push("");
  if (recentRegistry.length === 0) {
    summaryLines.push("- No new registry items created in the last 7 days.");
  } else {
    recentRegistry.forEach((item) => {
      summaryLines.push(`- ${item.name} (${item.kind}) - created ${new Date(item.createdAt).toLocaleString()}`);
    });
  }

  const dateLabel = now.toISOString().slice(0, 10);
  return {
    content: summaryLines.join("\n"),
    filename: `labbook-weekly-summary-${dateLabel}.md`
  };
}

export function htmlToPlainText(html: string) {
  if (typeof document !== "undefined") {
    const container = document.createElement("div");
    container.innerHTML = html;
    return (container.textContent || "")
      .replace(/\s+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .replace(/[ \t]{2,}/g, " ")
      .trim();
  }
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function sanitizeHandoffAgentOutput(content: string) {
  const blockedPatterns = [
    /\blab\.md\b/i,
    /\bidentity\.md\b/i,
    /\buser\.md\b/i,
    /\bsoul\.md\b/i,
    /\bonboard(?:ing)?\b/i,
    /\bresearch focus\b/i,
    /\bwhat should i set as\b/i,
    /\bcan you answer\b/i,
    /\bplease provide\b/i,
    /\bneed (more|additional) information\b/i
  ];
  return content
    .split(/\r?\n/)
    .filter((line) => {
      const trimmed = line.trim();
      if (!trimmed) return true;
      if (trimmed.includes("?")) return false;
      return !blockedPatterns.some((pattern) => pattern.test(trimmed));
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function buildEntryHandoffPrompt(bundles: EntryHandoffBundle[]) {
  const sourceBlocks = bundles
    .map((bundle, index) => {
      const excerpt = bundle.entry.contentHtml ? htmlToPlainText(bundle.entry.contentHtml).slice(0, 5000) : "";
      const attachmentsLabel = bundle.attachments.length > 0 ? bundle.attachments.join(", ") : "None";
      return [
        `Entry ${index + 1}: #${bundle.entry.id}`,
        `Title: ${bundle.entry.title || "Untitled"}`,
        `Project: ${bundle.entry.project || "Unfiled"}`,
        `Updated: ${new Date(bundle.entry.updatedAt || bundle.entry.createdAt).toLocaleString()}`,
        `Tags: ${bundle.entry.tags?.length ? bundle.entry.tags.join(", ") : "None"}`,
        `Attachments: ${attachmentsLabel}`,
        "Notes:",
        excerpt || "(No content)"
      ].join("\n");
    })
    .join("\n\n---\n\n");

  return [
    "Create a concise lab handoff note in markdown based only on the selected notebook entries below.",
    "Important constraints:",
    "- Output only handoff content related to the selected files.",
    "- Do not ask onboarding questions.",
    "- Do not mention LAB.md, USER.md, IDENTITY.md, SOUL.md, or setup steps.",
    "- Do not ask the user for any missing information.",
    "Use these sections:",
    "1. Executive summary",
    "2. What was completed",
    "3. Key results and observations",
    "4. Open issues/risks",
    "5. Recommended next steps",
    "6. Referenced files",
    "If data is missing, write 'Unknown'.",
    "",
    "Selected entry files:",
    sourceBlocks
  ].join("\n");
}

export function buildEntryHandoffMarkdown(
  bundles: EntryHandoffBundle[],
  message: Pick<ChatMessage, "content"> | { content: string },
  now: Date = new Date()
) {
  const sanitizedBody = sanitizeHandoffAgentOutput(message.content || "");
  const fallbackBody = [
    "## Executive summary",
    `Handoff generated from ${bundles.length} selected entr${bundles.length === 1 ? "y" : "ies"}.`,
    "",
    "## What was completed",
    ...bundles.map((bundle) => `- Reviewed entry #${bundle.entry.id}: ${bundle.entry.title || "Untitled"}`),
    "",
    "## Key results and observations",
    "- Unknown",
    "",
    "## Open issues/risks",
    "- Unknown",
    "",
    "## Recommended next steps",
    "- Continue from the listed source entries.",
    "",
    "## Referenced files",
    ...bundles.map((bundle) => {
      const attachments = bundle.attachments.length > 0 ? bundle.attachments.join(", ") : "None";
      return `- Entry #${bundle.entry.id}: ${bundle.entry.title || "Untitled"} (attachments: ${attachments})`;
    })
  ].join("\n");
  const dateLabel = now.toISOString().slice(0, 10);
  const selectedLabel = bundles
    .map((bundle) => `#${bundle.entry.id} ${bundle.entry.title || "Untitled"}`)
    .join(", ");
  return {
    content: [
      `# Entry Handoff (${dateLabel})`,
      "",
      `Generated: ${now.toLocaleString()}`,
      `Source entries: ${selectedLabel}`,
      "",
      sanitizedBody || fallbackBody
    ].join("\n"),
    filename: `labbook-entry-handoff-${dateLabel}.md`
  };
}
