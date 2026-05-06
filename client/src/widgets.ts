import { Widget } from "./types";

function encodeBase64Unicode(value: string) {
  // btoa is Latin1-only; this handles UTF-8 safely.
  return window.btoa(unescape(encodeURIComponent(value)));
}

function decodeBase64Unicode(value: string) {
  return decodeURIComponent(escape(window.atob(value)));
}

export function encodeWidget(widget: Widget) {
  return encodeBase64Unicode(JSON.stringify(widget));
}

export function decodeWidget(encoded: string): Widget | null {
  if (!encoded) return null;
  try {
    const json = decodeBase64Unicode(encoded);
    const parsed = JSON.parse(json) as Widget;
    if (!parsed || typeof parsed !== "object") return null;
    if (typeof parsed.id !== "number") return null;
    if (typeof parsed.type !== "string") return null;
    return parsed;
  } catch {
    return null;
  }
}

export function nextWidgetId(contentHtml: string) {
  try {
    const doc = new DOMParser().parseFromString(contentHtml || "", "text/html");
    const nodes = Array.from(doc.querySelectorAll("div[data-widget]"));
    let maxId = -1;
    nodes.forEach((el) => {
      const raw = el.getAttribute("data-widget") ?? "";
      const id = Number(raw);
      if (Number.isFinite(id) && id > maxId) maxId = id;
    });
    return maxId + 1;
  } catch {
    return 0;
  }
}

export function shiftWidgetIds(renderedHtml: string, widgets: Widget[], offset: number) {
  if (!offset) return { renderedHtml, widgets };

  const shiftedWidgets = widgets.map((widget) => {
    const next: Widget = { ...widget, id: widget.id + offset };
    // If calculatedField expression references wN tokens, shift them too.
    if (next.type === "calculatedField") {
      const expr = (next.measurements as any)?.expression;
      if (typeof expr === "string") {
        const shifted = expr.replace(/\bw(\d+)(?=(_|\b))/g, (_m, idStr) => {
          const id = Number(idStr);
          if (!Number.isFinite(id)) return _m;
          return `w${id + offset}`;
        });
        next.measurements = { ...(next.measurements ?? {}), expression: shifted };
      }
    }
    if (next.measurements) {
      const updated: Record<string, unknown> = { ...(next.measurements ?? {}) };
      let changed = false;
      Object.entries(updated).forEach(([key, value]) => {
        if (typeof value !== "string") return;
        const replaced = value.replace(/\{\{\s*w(\d+)(\.[^}]+)?\s*\}\}/g, (_m, idStr, tail) => {
          const id = Number(idStr);
          if (!Number.isFinite(id)) return _m;
          return `{{w${id + offset}${tail ?? ""}}}`;
        });
        if (replaced !== value) {
          updated[key] = replaced;
          changed = true;
        }
      });
      if (changed) {
        next.measurements = updated;
      }
    }
    return next;
  });

  // Rewrite placeholders in HTML.
  try {
    const doc = new DOMParser().parseFromString(renderedHtml || "", "text/html");
    const nodes = Array.from(doc.querySelectorAll("div[data-widget]"));
    nodes.forEach((el) => {
      const raw = el.getAttribute("data-widget") ?? "";
      const id = Number(raw);
      if (!Number.isFinite(id)) return;
      el.setAttribute("data-widget", String(id + offset));
    });
    return { renderedHtml: doc.body.innerHTML, widgets: shiftedWidgets };
  } catch {
    return {
      renderedHtml: renderedHtml.replace(/data-widget=("|')(\d+)(\1)/g, (_m, q, idStr) => {
        const id = Number(idStr);
        if (!Number.isFinite(id)) return _m;
        return `data-widget=${q}${id + offset}${q}`;
      }),
      widgets: shiftedWidgets
    };
  }
}

export function injectWidgetsIntoHtml(contentHtml: string, widgets: Widget[]) {
  if (!widgets || widgets.length === 0) return contentHtml;
  const doc = new DOMParser().parseFromString(contentHtml || "", "text/html");

  const byId = new Map<number, Widget>();
  widgets.forEach((w) => byId.set(w.id, w));

  const nodes = Array.from(doc.querySelectorAll("div[data-widget]"));
  nodes.forEach((el) => {
    const raw = el.getAttribute("data-widget") ?? "";
    const id = Number(raw);
    if (!Number.isFinite(id)) return;
    const widget = byId.get(id);
    if (!widget) return;
    el.setAttribute("data-widget-json", encodeWidget(widget));
  });

  return doc.body.innerHTML;
}

export function extractWidgetsFromHtml(contentHtml: string) {
  const widgets: Widget[] = [];
  const doc = new DOMParser().parseFromString(contentHtml || "", "text/html");
  const nodes = Array.from(doc.querySelectorAll("div[data-widget][data-widget-json]"));
  nodes.forEach((el) => {
    const id = Number(el.getAttribute("data-widget") ?? "");
    if (!Number.isFinite(id)) return;
    const encoded = el.getAttribute("data-widget-json") ?? "";
    const decoded = decodeWidget(encoded);
    if (!decoded) return;
    widgets.push({ ...decoded, id });
  });
  widgets.sort((a, b) => a.id - b.id);
  return widgets;
}

export function stripWidgetJsonFromHtml(contentHtml: string) {
  const doc = new DOMParser().parseFromString(contentHtml || "", "text/html");
  const nodes = Array.from(doc.querySelectorAll("div[data-widget][data-widget-json]"));
  nodes.forEach((el) => el.removeAttribute("data-widget-json"));
  return doc.body.innerHTML;
}
