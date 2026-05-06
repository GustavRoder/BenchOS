const IMG_SRC_PATTERN = /(<img\b[^>]*?\bsrc\s*=\s*)(["'])([^"']*)(\2)/gi;
const RENDERED_IMAGE_CAPTION_FIGURE_PATTERN =
  /<figure\b[^>]*>\s*(<img\b[^>]*\bdata-caption\s*=\s*(["'])[^"']*\2[^>]*>)\s*<figcaption\b[^>]*>[\s\S]*?<\/figcaption>\s*<\/figure>/gi;
const UPLOADS_PREFIX = "/uploads/";
const ATTACHMENT_DOWNLOAD_PATTERN = /^\/api\/(?:entries|registry)\/\d+\/attachments\/\d+\/download(?:[?#].*)?$/i;

function toCanonicalUploadsPath(src: string): string | null {
  const trimmed = src.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith(UPLOADS_PREFIX)) return trimmed;
  if (trimmed.startsWith("uploads/")) return `/${trimmed}`;

  try {
    const parsed = new URL(trimmed);
    if (!parsed.pathname.startsWith(UPLOADS_PREFIX)) return null;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}

function rewriteImageSrc(
  html: string,
  rewrite: (src: string) => string | null
): string {
  if (!html || html.indexOf("<img") === -1) return html;
  return html.replace(IMG_SRC_PATTERN, (full, prefix, quote, src) => {
    const next = rewrite(src);
    if (!next || next === src) return full;
    return `${prefix}${quote}${next}${quote}`;
  });
}

export function normalizeNotebookImageCaptionsForEditorHtml(html: string): string {
  if (!html || html.indexOf("<figcaption") === -1 || html.indexOf("data-caption") === -1) return html;
  return html.replace(RENDERED_IMAGE_CAPTION_FIGURE_PATTERN, (_full, imageTag: string) => imageTag);
}

export function normalizeNotebookImageSrcForStorage(html: string): string {
  return rewriteImageSrc(normalizeNotebookImageCaptionsForEditorHtml(html), (src) => toCanonicalUploadsPath(src) ?? src);
}

export function normalizeNotebookImageSrcForRender(html: string, apiBaseUrl: string): string {
  const base = apiBaseUrl.replace(/\/+$/, "");
  return rewriteImageSrc(normalizeNotebookImageCaptionsForEditorHtml(html), (src) => {
    const canonical = toCanonicalUploadsPath(src);
    if (canonical) {
      return base ? `${base}${canonical}` : canonical;
    }

    const trimmed = src.trim();
    if (!ATTACHMENT_DOWNLOAD_PATTERN.test(trimmed)) return src;

    const token =
      typeof window !== "undefined" ? window.localStorage.getItem("labbook_token")?.trim() || "" : "";
    const nextUrl = new URL(trimmed, base ? `${base}/` : window.location.origin);
    if (token && !nextUrl.searchParams.get("token")) {
      nextUrl.searchParams.set("token", token);
    }
    if (!base && nextUrl.origin === window.location.origin) {
      return `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`;
    }
    return nextUrl.toString();
  });
}
