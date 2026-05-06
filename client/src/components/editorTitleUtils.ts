export const escapeHtml = (value: string) =>
  value.replace(/[&<>"]/g, (char) => {
    switch (char) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case "\"":
        return "&quot;";
      default:
        return char;
    }
  });

export const ensureTitleInContent = (html: string, nextTitle: string) => {
  const trimmed = html.trim();
  if (!trimmed && !nextTitle) return "<h1></h1><p></p>";
  if (!trimmed) return `<h1>${escapeHtml(nextTitle)}</h1><p></p>`;
  const parser = new DOMParser();
  const doc = parser.parseFromString(trimmed, "text/html");
  const first = doc.body.firstElementChild;
  if (first && first.tagName === "H1") {
    if (nextTitle && first.textContent !== nextTitle) {
      first.textContent = nextTitle;
      return doc.body.innerHTML;
    }
    return trimmed;
  }
  const titleHtml = nextTitle ? `<h1>${escapeHtml(nextTitle)}</h1>` : "<h1></h1>";
  return `${titleHtml}${trimmed}`;
};
