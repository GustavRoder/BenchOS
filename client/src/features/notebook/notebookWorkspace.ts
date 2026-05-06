import { extractWidgetsFromHtml, injectWidgetsIntoHtml } from "../../widgets";
import { normalizeWidgetType } from "../../widgetTypes";
import type { Attachment, Entry, EntryDraft, EntryVersion, RegistryItem, Widget } from "../../types";

export type NotebookTab = {
  key: string;
  entryId: number | null;
  entry: Entry | null;
  draft: EntryDraft;
  draftWidgets: Widget[];
  versions: EntryVersion[];
  selectedVersionId: number | null;
  attachments: Attachment[];
  lastSavedSignature: string;
};

export type StoredNotebookTab = {
  key: string;
  entryId: number | null;
  draft: EntryDraft;
  draftWidgets: Widget[];
  lastSavedSignature: string;
};

export type StoredNotebookTabsState = {
  activeTabKey: string | null;
  tabs: StoredNotebookTab[];
};

export type NotebookTabLiveSnapshot = {
  contentHtml: string;
  widgets: Widget[];
};

export type MoveUndoToast = {
  token: string;
  entryIds: number[];
  previousProjects: Record<number, string>;
  movedToProject: string;
};

export type NotebookEntryPayload = {
  title: string;
  project: string;
  tags: string[];
  contentHtml: string;
  widgets: Widget[];
  metadata: Record<string, unknown>;
  registryLinks: Array<{
    registryId: number;
    linkType: "uses" | "produces";
    details: Record<string, unknown>;
  }>;
};

export const emptyEntry: EntryDraft = {
  title: "",
  project: "",
  tags: [],
  contentHtml: "",
  metadata: {},
  registryLinks: []
};

function sanitizeNotebookPathSegment(value: string, fallback = "") {
  const sanitized = value
    .replace(/[\\/]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return sanitized || fallback;
}

export function splitNotebookPathSegments(path: string) {
  return path
    .split("/")
    .map((segment) => sanitizeNotebookPathSegment(segment))
    .filter(Boolean);
}

export function joinNotebookPathSegments(segments: string[]) {
  return segments
    .map((segment) => sanitizeNotebookPathSegment(segment))
    .filter(Boolean)
    .join("/");
}

export function normalizeNotebookPath(path: string | null | undefined) {
  if (typeof path !== "string") return "";
  return joinNotebookPathSegments(splitNotebookPathSegments(path));
}

export function isSameOrChildNotebookPath(path: string, parentPath: string) {
  const normalizedPath = normalizeNotebookPath(path).toLowerCase();
  const normalizedParentPath = normalizeNotebookPath(parentPath).toLowerCase();
  if (!normalizedPath || !normalizedParentPath) return false;
  return normalizedPath === normalizedParentPath || normalizedPath.startsWith(`${normalizedParentPath}/`);
}

export function createEmptyNotebookDraft(project = ""): EntryDraft {
  return {
    ...emptyEntry,
    project: normalizeNotebookPath(project)
  };
}

export const DEFAULT_VISIBLE_NOTEBOOK_TABS = 10;
export const NOTEBOOK_TAB_SLOT_WIDTH = 126;
export const NOTEBOOK_TAB_PLUS_WIDTH = 34;
export const NOTEBOOK_TAB_OVERFLOW_WIDTH = 34;

export function parseStoredNotebookTabs(raw: string | null): StoredNotebookTabsState {
  if (!raw) {
    return { activeTabKey: null, tabs: [] };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<StoredNotebookTabsState>;
    if (!parsed || typeof parsed !== "object") {
      return { activeTabKey: null, tabs: [] };
    }
    const activeTabKey = typeof parsed.activeTabKey === "string" ? parsed.activeTabKey : null;
    const rawTabs = Array.isArray(parsed.tabs) ? parsed.tabs : [];
    const parseEntryIdFromKey = (key: string) => {
      const match = /^entry:(\d+)$/i.exec(key.trim());
      if (!match) return null;
      const value = Number(match[1]);
      return Number.isFinite(value) ? value : null;
    };
    const tabs = rawTabs.reduce<StoredNotebookTab[]>((acc, tab) => {
      if (!tab || typeof tab !== "object") return acc;
      const rawTab = tab as Partial<StoredNotebookTab>;
      if (typeof rawTab.key !== "string") return acc;
      const draft = rawTab.draft && typeof rawTab.draft === "object" ? rawTab.draft : emptyEntry;
      const parsedEntryId =
        typeof rawTab.entryId === "number" && Number.isFinite(rawTab.entryId)
          ? rawTab.entryId
          : parseEntryIdFromKey(rawTab.key);
      acc.push({
        key: rawTab.key,
        entryId: parsedEntryId,
        draft: {
          title: typeof draft.title === "string" ? draft.title : "",
          project: typeof draft.project === "string" ? draft.project : "",
          tags: Array.isArray(draft.tags) ? draft.tags.filter((tag): tag is string => typeof tag === "string") : [],
          contentHtml: typeof draft.contentHtml === "string" ? draft.contentHtml : "",
          metadata: draft.metadata && typeof draft.metadata === "object" ? draft.metadata : {},
          registryLinks: Array.isArray(draft.registryLinks) ? draft.registryLinks : []
        },
        draftWidgets: Array.isArray(rawTab.draftWidgets) ? rawTab.draftWidgets : [],
        lastSavedSignature: typeof rawTab.lastSavedSignature === "string" ? rawTab.lastSavedSignature : ""
      });
      return acc;
    }, []);
    return { activeTabKey, tabs };
  } catch {
    return { activeTabKey: null, tabs: [] };
  }
}

export function buildStoredNotebookTabsState(
  activeTabKey: string | null,
  tabs: NotebookTab[],
  activeTabSnapshot?: NotebookTabLiveSnapshot | null
): StoredNotebookTabsState {
  return {
    activeTabKey,
    tabs: tabs.map((tab) => {
      const isActiveTab = activeTabKey != null && tab.key === activeTabKey;
      const snapshot = isActiveTab ? activeTabSnapshot : null;
      return {
        key: tab.key,
        entryId: tab.entryId,
        draft: snapshot ? { ...tab.draft, contentHtml: snapshot.contentHtml } : tab.draft,
        draftWidgets: snapshot?.widgets ?? tab.draftWidgets,
        lastSavedSignature: tab.lastSavedSignature
      };
    })
  };
}

export function normalizeRegistryLinks(links?: Entry["registryLinks"]) {
  return links ?? [];
}

function normalizeWidgetForSave(widget: Widget): Widget {
  const normalizedType = normalizeWidgetType(widget.type);
  const normalizedWidget = normalizedType === widget.type ? widget : { ...widget, type: normalizedType };

  if (normalizedType === "proteinParams") {
    const measurements: Record<string, unknown> = { ...(widget.measurements ?? {}) };
    const from: Record<string, unknown> = widget.computedFrom ?? {};
    const ensure = (key: string, value: unknown) => {
      if (measurements[key] == null && value !== undefined) {
        measurements[key] = value;
      }
    };
    const proteinName = (measurements.proteinName as string) ?? (from.proteinName as string) ?? (from.registryName as string);
    ensure("proteinName", proteinName);
    ensure("name", proteinName);
    ensure("molecularWeightDa", measurements.molecularWeightDa ?? from.molecularWeightDa);
    const epsilon = (measurements.extinctionCoeff as unknown) ?? (measurements.molarExtinctionCoeff as unknown) ?? from.extinctionCoeff ?? from.molarExtinctionCoeff;
    ensure("extinctionCoeff", epsilon);
    ensure("molarExtinctionCoeff", epsilon);
    const aa = (measurements.aminoAcids as unknown) ?? measurements.sequenceLength ?? from.aminoAcids ?? from.sequenceLength;
    ensure("aminoAcids", aa);
    ensure("sequenceLength", aa);
    ensure("pI", measurements.pI ?? from.pI);
    ensure("tag", measurements.tag ?? from.tag);
    ensure("cleavageSite", measurements.cleavageSite ?? from.cleavageSite);
    ensure("cleavedName", measurements.cleavedName ?? from.cleavedName);
    ensure("cleavedAminoAcids", measurements.cleavedAminoAcids ?? from.cleavedAminoAcids);
    ensure("cleavedSequenceLength", measurements.cleavedSequenceLength ?? from.cleavedSequenceLength);
    ensure("cleavedMolecularWeightDa", measurements.cleavedMolecularWeightDa ?? from.cleavedMolecularWeightDa);
    const cleavedEps =
      measurements.cleavedExtinctionCoeff ??
      measurements.cleavedMolarExtinctionCoeff ??
      from.cleavedExtinctionCoeff ??
      from.cleavedMolarExtinctionCoeff;
    ensure("cleavedExtinctionCoeff", cleavedEps);
    ensure("cleavedMolarExtinctionCoeff", cleavedEps);
    ensure("cleavedPI", measurements.cleavedPI ?? from.cleavedPI);
    return { ...normalizedWidget, measurements };
  }
  if (normalizedType === "a280Calculator") {
    const measurements: Record<string, unknown> = { ...(widget.measurements ?? {}) };
    const from: Record<string, unknown> = widget.computedFrom ?? {};
    const ensure = (key: string, value: unknown) => {
      if (measurements[key] == null && value !== undefined) {
        measurements[key] = value;
      }
    };
    ensure("proteinName", measurements.proteinName ?? from.proteinName ?? from.registryName);
    ensure("molecularWeightDa", measurements.molecularWeightDa ?? from.molecularWeightDa);
    const eps =
      measurements.molarExtinctionCoeff ??
      measurements.extinctionCoeff ??
      from.molarExtinctionCoeff ??
      from.extinctionCoeff;
    ensure("molarExtinctionCoeff", eps);
    ensure("extinctionCoeff", eps);
    ensure("dilutionFactor", measurements.dilutionFactor ?? 1);
    ensure("pathLength", measurements.pathLength ?? 1);
    return { ...normalizedWidget, measurements };
  }
  if (normalizedType === "yieldCalculator") {
    const measurements: Record<string, unknown> = { ...(widget.measurements ?? {}) };
    const from: Record<string, unknown> = widget.computedFrom ?? {};
    const ensure = (key: string, value: unknown) => {
      if (measurements[key] == null && value !== undefined) {
        measurements[key] = value;
      }
    };
    ensure("proteinName", measurements.proteinName ?? from.proteinName ?? from.registryName);
    ensure("molecularWeightDa", measurements.molecularWeightDa ?? from.molecularWeightDa);
    const eps =
      measurements.molarExtinctionCoeff ??
      measurements.extinctionCoeff ??
      from.molarExtinctionCoeff ??
      from.extinctionCoeff;
    ensure("molarExtinctionCoeff", eps);
    ensure("extinctionCoeff", eps);
    ensure("volumeMl", measurements.volumeMl ?? measurements.volume);
    ensure("aliquotSizeUl", measurements.aliquotSizeUl ?? measurements.aliquotSize);
    ensure("aliquotCount", measurements.aliquotCount);
    return { ...normalizedWidget, measurements };
  }
  return normalizedWidget;
}

export function collectDraftWidgetsForSave(draft: EntryDraft, draftWidgets: Widget[]) {
  const fromHtml = extractWidgetsFromHtml(draft.contentHtml);
  if (draftWidgets.length === 0) return fromHtml;
  if (fromHtml.length === 0) return draftWidgets;

  const byId = new Map<number, Widget>();
  fromHtml.forEach((widget) => byId.set(widget.id, widget));
  draftWidgets.forEach((widget) => byId.set(widget.id, widget));
  return Array.from(byId.values()).sort((left, right) => left.id - right.id);
}

export function buildNotebookPayload(draft: EntryDraft, draftWidgets: Widget[]): NotebookEntryPayload {
  const widgets = collectDraftWidgetsForSave(draft, draftWidgets).map(normalizeWidgetForSave);
  const contentHtml = injectWidgetsIntoHtml(draft.contentHtml, widgets);
  return {
    title: draft.title.trim(),
    project: draft.project ?? "",
    tags: draft.tags,
    contentHtml,
    widgets,
    metadata: draft.metadata ?? {},
    registryLinks: (draft.registryLinks ?? []).map((link) => ({
      registryId: link.registryId,
      linkType: link.linkType,
      details: link.details ?? {}
    }))
  };
}

export function buildEntrySignature(entryId: number | null, payload: NotebookEntryPayload) {
  return JSON.stringify(payload) + `|${entryId ?? "new"}`;
}

export function toEntryDraft(entry: Entry): EntryDraft {
  return {
    title: entry.title,
    project: entry.project ?? "",
    tags: entry.tags,
    contentHtml: injectWidgetsIntoHtml(entry.contentHtml, entry.widgets ?? []),
    metadata: entry.metadata ?? {},
    registryLinks: normalizeRegistryLinks(entry.registryLinks)
  };
}

export function toEntryWidgets(entry: Entry) {
  return entry.widgets ?? extractWidgetsFromHtml(entry.contentHtml);
}

export function buildDraftTabKey(sequence: number, now = Date.now()) {
  return `new:${now.toString(36)}:${sequence}`;
}

export function parseLinkDetails(raw: string) {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed;
      }
      throw new Error("Details must be a JSON object.");
    } catch (error) {
      throw new Error(error instanceof Error ? error.message : "Invalid JSON.");
    }
  }
  const details: Record<string, unknown> = {};
  trimmed.split(",").forEach((pair) => {
    const [key, value] = pair.split("=").map((item) => item.trim());
    if (!key) return;
    if (!value) {
      details[key] = "";
      return;
    }
    const numeric = Number(value);
    if (Number.isFinite(numeric) && value !== "") {
      details[key] = numeric;
    } else if (value.toLowerCase() === "true") {
      details[key] = true;
    } else if (value.toLowerCase() === "false") {
      details[key] = false;
    } else {
      details[key] = value;
    }
  });
  return details;
}

export function formatLinkDetails(details: Record<string, unknown> | undefined) {
  if (!details || Object.keys(details).length === 0) return "";
  return Object.entries(details)
    .map(([key, value]) => `${key}=${String(value)}`)
    .join(", ");
}

export function buildRegistryItemMap(registry: RegistryItem[], linkableRegistry: RegistryItem[]) {
  const map = new Map<number, RegistryItem>();
  registry.forEach((item) => map.set(item.id, item));
  linkableRegistry.forEach((item) => map.set(item.id, item));
  return map;
}

export function filterLinkableRegistry(linkableRegistry: RegistryItem[], query: string) {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) {
    return linkableRegistry;
  }
  return linkableRegistry.filter((item) => {
    const haystack = `${item.name} ${item.kind} ${item.id}`.toLowerCase();
    return haystack.includes(normalizedQuery);
  });
}

export function getNotebookTabLabel(tab: Pick<NotebookTab, "draft" | "entry" | "entryId">) {
  const label = tab.draft.title?.trim() || tab.entry?.title?.trim() || "";
  if (label) return label;
  return tab.entryId == null ? "Untitled draft" : "Untitled entry";
}

export function getNotebookTabCapacity(stripWidth: number, tabCount: number) {
  if (stripWidth <= 0) return DEFAULT_VISIBLE_NOTEBOOK_TABS;
  const baseCapacity = Math.max(1, Math.floor((stripWidth - NOTEBOOK_TAB_PLUS_WIDTH) / NOTEBOOK_TAB_SLOT_WIDTH));
  if (tabCount <= baseCapacity) return baseCapacity;
  return Math.max(
    1,
    Math.floor((stripWidth - NOTEBOOK_TAB_PLUS_WIDTH - NOTEBOOK_TAB_OVERFLOW_WIDTH) / NOTEBOOK_TAB_SLOT_WIDTH)
  );
}

export function getVisibleNotebookTabs(tabs: NotebookTab[], activeTabKey: string | null, tabCapacity: number) {
  if (tabs.length <= tabCapacity) {
    return {
      visibleNotebookTabs: tabs,
      overflowNotebookTabs: [] as NotebookTab[]
    };
  }

  let visibleTabs = tabs.slice(0, tabCapacity);
  let overflowTabs = tabs.slice(tabCapacity);

  if (activeTabKey && !visibleTabs.some((tab) => tab.key === activeTabKey)) {
    const activeOverflowTab = overflowTabs.find((tab) => tab.key === activeTabKey);
    if (activeOverflowTab && visibleTabs.length > 0) {
      const displaced = visibleTabs[visibleTabs.length - 1];
      visibleTabs = [...visibleTabs.slice(0, -1), activeOverflowTab];
      overflowTabs = [displaced, ...overflowTabs.filter((tab) => tab.key !== activeTabKey)];
    }
  }

  return {
    visibleNotebookTabs: visibleTabs,
    overflowNotebookTabs: overflowTabs
  };
}
