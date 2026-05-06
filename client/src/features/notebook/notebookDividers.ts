export type NotebookDividerSection = {
  sectionId: string;
  title: string;
  meta: string;
  label: string;
  searchText: string;
};

function normalizeDividerText(value: string | null | undefined) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

function extractDividerAttribute(source: string, attribute: string) {
  const pattern = new RegExp(`${attribute}=(["'])(.*?)\\1`, "i");
  const match = source.match(pattern);
  return normalizeDividerText(match?.[2]);
}

export function extractNotebookDividerSections(contentHtml: string): NotebookDividerSection[] {
  if (!contentHtml.trim()) return [];

  const dividerMatches = Array.from(contentHtml.matchAll(/<([a-z0-9-]+)\b([^>]*data-notebook-divider[^>]*)>/gi));

  return dividerMatches.map((match, index) => {
    const attributeSource = match[2] ?? "";
    const title = extractDividerAttribute(attributeSource, "data-title") || `Section ${index + 1}`;
    const meta = extractDividerAttribute(attributeSource, "data-meta");
    const sectionId = extractDividerAttribute(attributeSource, "data-section-id") || `section-${index + 1}`;
    const label = meta ? `${title} · ${meta}` : title;
    return {
      sectionId,
      title,
      meta,
      label,
      searchText: `${title} ${meta}`.trim().toLowerCase()
    };
  });
}
