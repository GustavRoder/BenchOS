import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import {
  createRegistryShare,
  deleteRegistryAttachment,
  deleteRegistryShare,
  downloadRegistryAttachment,
  fetchRegistryAttachmentSeqviz,
  fetchRegistry,
  fetchRegistryAttachments,
  fetchRegistryItem,
  fetchRegistryTablePreferences,
  checkRegistrySequenceDuplicates,
  formatRegistrySequenceDuplicateMessage,
  type ParseRegistrySnapgeneResponse,
  type RegistryTableColumnPreference,
  type RegistryTablePreferencesState,
  type SnapGenePrimerSuggestion,
  type SeqVizPayload,
  fetchRegistryShares,
  computeRegistryProteinsFromSeqviz,
  resolveRegistryPaperMetadata,
  saveRegistryTablePreferences,
  fetchUsers,
  parseRegistrySnapgene
} from "../api";
import { Attachment, RegistryItem, RegistryEntryLink, Share, User } from "../types";
import {
  ArrowUpDown,
  Check,
  ChevronDown,
  Columns3,
  Download,
  Globe2,
  Lock,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
  UserPlus,
  X
} from "lucide-react";
import { useLocalWorkspaceSidebar } from "../hooks/useLocalWorkspaceSidebar";
import { useSidebarWidthCompact } from "../hooks/useSidebarWidthCompact";
import WorkspaceSidebarChatAction from "./WorkspaceSidebarChatAction";
import { SeqViz } from "seqviz";
import seqparse from "seqparse";
import {
  buildHierarchyAncestors,
  buildHierarchyDescendants,
  buildHierarchyMaps,
  buildHierarchySelectionSet,
  canUseAsParentCandidate,
  getHierarchyStage,
  parseParentLinks,
  type ParentLink,
  wouldCreateHierarchyCycle
} from "./registryHierarchy";
import { formatRegistryValueWithUnit, getRegistryFieldValue, getRegistryFields } from "./registryFields";

type RegistryProps = {
  userId: number | null;
  items: RegistryItem[];
  lookupItems: RegistryItem[];
  total: number;
  kindCounts: Record<string, number>;
  page: number;
  pageSize: number;
  query: string;
  activeTab: string;
  isAdmin: boolean;
  showMineOnly: boolean;
  showAttachmentsOnly: boolean;
  onQueryChange: (value: string) => void;
  onTabChange: (value: string) => void;
  onShowMineOnlyChange: (value: boolean) => void;
  onShowAttachmentsOnlyChange: (value: boolean) => void;
  onPageChange: (page: number) => void;
  onCreate: (item: Omit<RegistryItem, "id" | "createdAt">) => Promise<{ metadata?: Record<string, unknown> | null }>;
  onUpdate: (id: number, item: Omit<RegistryItem, "id" | "createdAt">) => Promise<{ ok: boolean; metadata?: Record<string, unknown> | null }>;
  onDelete: (id: number) => Promise<{ ok: boolean }>;
  onUploadAttachment: (id: number, file: File) => Promise<unknown>;
  onSelectionChange?: (item: Pick<RegistryItem, "id" | "name" | "kind"> | null) => void;
  onOpenNotebookEntry?: (entryId: number) => void | Promise<void>;
  onOpenSequenceWorkspace?: (item: Pick<RegistryItem, "id" | "name" | "kind">) => void;
  createOpen: boolean;
  onOpenCreate: () => void;
  onCloseCreate: () => void;
  onOpenChat: () => void;
};

const kinds = [
  "Protein",
  "Primers",
  "Plasmid",
  "Expression",
  "Protein preparation",
  "Cryo-EM Grid",
  "Papers",
  "Cell line",
  "Instrument"
];

const KIND_COLORS: Record<string, string> = {
  "Protein": "#a855f7",
  "Primers": "#f59e0b",
  "Plasmid": "#3b82f6",
  "Expression": "#8b5cf6",
  "Protein preparation": "#ec4899",
  "Cryo-EM Grid": "#06b6d4",
  "Papers": "#6b7280",
  "Cell line": "#ef4444",
  "Instrument": "#14b8a6"
};

function displayRegistryKindLabel(kind: string) {
  return kind === "Primers" ? "Oligos" : kind;
}

function KindDot({ kind }: { kind: string }) {
  const color = KIND_COLORS[kind] ?? "#9ca3af";
  return <span className="registry-kind-dot" style={{ background: color }} />;
}

function getRegistryKindColor(kind: string | null | undefined) {
  return KIND_COLORS[kind ?? ""] ?? "#9ca3af";
}

function getRegistryNodeStyle(kind: string | null | undefined) {
  return { "--registry-node-color": getRegistryKindColor(kind) } as CSSProperties;
}

function RegistryConnectionNode({
  name,
  kind,
  id,
  badge,
  isCurrent = false,
  className = "",
  children
}: {
  name: string;
  kind: string;
  id?: number;
  badge?: string | null;
  isCurrent?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div
      className={`registry-colored-node${isCurrent ? " current" : ""}${className ? ` ${className}` : ""}`}
      style={getRegistryNodeStyle(kind)}
    >
      <div className="registry-colored-node-title">
        <span className="registry-colored-node-dot" aria-hidden="true" />
        <strong>{name}</strong>
        {badge ? <span className="registry-tree-chip">{badge}</span> : null}
      </div>
      <span className="registry-colored-node-meta">
        {displayRegistryKindLabel(kind)}
        {id != null ? ` | #${id}` : ""}
      </span>
      {children}
    </div>
  );
}

type FloatingFieldProps = {
  label: string;
  value: string;
  onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => void;
  as?: "input" | "textarea" | "select";
  type?: string;
  rows?: number;
  list?: string;
  className?: string;
  children?: React.ReactNode;
};

type EncodedProtein = {
  name: string;
  gene?: string;
  product?: string;
  sequenceLength?: number;
  sequenceAA?: string;
  molecularWeightDa?: number;
  molarExtinctionCoeff?: number;
  cleavedSequenceLength?: number;
  cleavedMolecularWeightDa?: number;
  cleavedMolarExtinctionCoeff?: number;
  tag?: string | null;
  tagLocation?: "N" | "C" | null;
  cleavageSite?: string | null;
  isTarget?: boolean;
  uniprotId?: string;
  domains?: DomainRow[];
};

type EncodedProteinMetadata = Omit<EncodedProtein, "domains"> & {
  domains?: {
    name?: string;
    start: number;
    end: number;
    color?: string;
    description?: string;
    status?: string;
  }[];
};

type EncodedProteinHydrateInput = Omit<EncodedProtein, "domains"> & {
  domains?: {
    id?: string;
    name?: string;
    start?: number | string;
    end?: number | string;
    color?: string;
    description?: string;
    status?: string;
  }[];
};

type DomainRow = {
  name: string;
  start: string;
  end: string;
  color: string;
  description: string;
  status: string;
};

type ComplexMemberRow = {
  name: string;
  uniprotId: string;
  stoichiometry: string;
};

type ProteinChainRow = {
  name: string;
  sequence: string;
};

type TrackItemRow = {
  label: string;
  position: string;
  color: string;
  description: string;
};

type ConstructRow = {
  label: string;
  range: string;
  system: string;
  status: string;
  color: string;
};

type RegistryViewerMode = "table" | "hierarchy" | "split";
type RegistrySortMode = "newest" | "oldest" | "name-asc" | "name-desc";

const REGISTRY_FILTER_MENU_WIDTH = 240;
const REGISTRY_FILTER_MENU_ESTIMATED_HEIGHT = 206;
const REGISTRY_SORT_MENU_WIDTH = 240;
const REGISTRY_SORT_MENU_ESTIMATED_HEIGHT = 320;
const REGISTRY_MENU_VIEWPORT_PADDING = 10;

function getClampedSidebarMenuPosition(
  x: number,
  y: number,
  width: number,
  estimatedHeight: number,
  containerRect?: DOMRect | null
) {
  if (typeof window === "undefined") {
    return { left: x, top: y };
  }

  const viewportMinLeft = REGISTRY_MENU_VIEWPORT_PADDING;
  const viewportMaxLeft = Math.max(REGISTRY_MENU_VIEWPORT_PADDING, window.innerWidth - width - REGISTRY_MENU_VIEWPORT_PADDING);
  const viewportMinTop = REGISTRY_MENU_VIEWPORT_PADDING;
  const viewportMaxTop = Math.max(REGISTRY_MENU_VIEWPORT_PADDING, window.innerHeight - estimatedHeight - REGISTRY_MENU_VIEWPORT_PADDING);

  let minLeft = viewportMinLeft;
  let maxLeft = viewportMaxLeft;
  let minTop = viewportMinTop;
  let maxTop = viewportMaxTop;

  if (containerRect) {
    const containerMinLeft = containerRect.left + REGISTRY_MENU_VIEWPORT_PADDING;
    const containerMaxLeft = containerRect.right - width - REGISTRY_MENU_VIEWPORT_PADDING;
    if (containerMaxLeft >= containerMinLeft) {
      minLeft = Math.max(minLeft, containerMinLeft);
      maxLeft = Math.min(maxLeft, containerMaxLeft);
    }
    const containerMinTop = containerRect.top + REGISTRY_MENU_VIEWPORT_PADDING;
    const containerMaxTop = containerRect.bottom - estimatedHeight - REGISTRY_MENU_VIEWPORT_PADDING;
    if (containerMaxTop >= containerMinTop) {
      minTop = Math.max(minTop, containerMinTop);
      maxTop = Math.min(maxTop, containerMaxTop);
    }
  }

  return {
    left: Math.min(Math.max(x, minLeft), maxLeft),
    top: Math.min(Math.max(y, minTop), maxTop)
  };
}

function getRegistrySidebarMenuPosition(
  anchor: HTMLElement | null,
  width: number,
  estimatedHeight: number,
  containerRect?: DOMRect | null
) {
  if (!anchor) return null;
  const rect = anchor.getBoundingClientRect();
  return getClampedSidebarMenuPosition(rect.left, rect.bottom + 6, width, estimatedHeight, containerRect);
}
type RegistryTableColumnDef = {
  id: string;
  label: string;
  width: string;
  minWidth: number;
  alwaysVisible?: boolean;
  wrap?: boolean;
  className?: string;
  renderCell: (item: RegistryItem) => React.ReactNode;
};

type TreeChildEdge = {
  childId: number;
  labels: string[];
};

type FlowNode = {
  id: number;
  x: number;
  y: number;
  depth: number;
  item: RegistryItem;
};

type FlowEdge = {
  fromId: number;
  toId: number;
  label: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
};

type PlasmidMapData = SeqVizPayload & {
  attachmentId: number;
  attachmentName: string;
};

type MapHoverTooltipState = {
  x: number;
  y: number;
  annotation: SeqVizPayload["annotations"][number];
};

type PrimerStats = {
  primerLength: number;
  primerGcContent: number;
  primerTm: number;
  primerMw: number;
};

type LinkedPrimerParent = {
  item: RegistryItem;
  relation?: string;
};

type ChildLink = {
  childRegistryId: number;
  relation?: string;
};

type LinkedPrimerAnnotationMeta = {
  sourceItemId: number;
  sourceItemName: string;
  relation?: string;
  stats: PrimerStats | null;
};

type SeqVizPrimer = {
  id?: string;
  name: string;
  start: number;
  end: number;
  direction: 1 | -1;
  color?: string;
};

type SeqVizSelection = {
  start: number;
  end: number;
};

const PRIMER_ANNOTATION_COLOR = "var(--seqviz-primer-color)";
const CIRCULAR_LABEL_MAX_CHARS = 40;
const registrySummarySkippedFields = new Set([
  "name",
  "kind",
  "description",
  "parentRegistryId",
  "parentRegistryIds",
  "parentLinks",
  "parentRelation"
]);
const REGISTRY_SPLIT_DEFAULT_RATIO = 0.54;
const REGISTRY_SPLIT_BREAKPOINT_PX = 1450;
const REGISTRY_SPLIT_HANDLE_WIDTH_PX = 12;
const REGISTRY_SPLIT_MIN_TABLE_WIDTH_PX = 360;
const REGISTRY_SPLIT_MIN_HIERARCHY_WIDTH_PX = 320;
const REGISTRY_TABLE_PREFERENCES_VERSION = 1;
const DEFAULT_REGISTRY_TABLE_COLUMN_PREFERENCE: RegistryTableColumnPreference = { order: [], hidden: [], widths: {} };

const PRIMER_BASE_CLASS_BY_NT: Record<string, string> = {
  A: "registry-primer-base-a",
  C: "registry-primer-base-c",
  G: "registry-primer-base-g",
  T: "registry-primer-base-t",
  U: "registry-primer-base-t",
};

function hasRegistrySummaryValue(metadata: RegistryItem["metadata"], fieldId: string) {
  if (!metadata || typeof metadata !== "object") return false;
  const source = metadata as Record<string, unknown>;
  if (!(fieldId in source)) return false;
  const value = source[fieldId];
  if (value == null) return false;
  if (typeof value === "string") return value.trim() !== "";
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value === "boolean") return true;
  if (Array.isArray(value)) return value.length > 0;
  return false;
}

function formatRegistrySummaryKeyLabel(key: string) {
  const normalized = key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized) return "Metadata";
  return normalized.charAt(0).toUpperCase() + normalized.slice(1);
}

function formatRegistrySummaryValue(value: unknown, key: string, registryItems: RegistryItem[]) {
  if (value == null) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "";
    if (/RefId$/i.test(key)) {
      const linked = registryItems.find((item) => item.id === value);
      return linked ? linked.name : `#${value}`;
    }
    return String(value);
  }
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) {
    const formatted = value
      .map((entry) => {
        if (typeof entry === "string") return entry.trim();
        if (typeof entry === "number" && Number.isFinite(entry)) return String(entry);
        if (typeof entry === "boolean") return entry ? "Yes" : "No";
        return "";
      })
      .filter(Boolean);
    return formatted.join(", ");
  }
  return "";
}

function isPrimerAnnotationType(type?: string, name?: string) {
  const normalizedType = (type ?? "").toLowerCase();
  if (normalizedType === "primer_bind" || normalizedType === "primer" || normalizedType === "primer_bind_rev") {
    return true;
  }
  return /\bprimer\b/i.test(name ?? "");
}

function normalizePrimerSequence(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const sequence = value.replace(/[^A-Za-z]/g, "").toUpperCase();
  if (!/^[ACGTRYSWKMBDHVNU]+$/.test(sequence)) return undefined;
  if (sequence.length < 8) return undefined;
  return sequence;
}

function normalizePrimerStatsSequence(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const sequence = value.replace(/[^A-Za-z]/g, "").toUpperCase().replace(/U/g, "T");
  if (!sequence || !/^[ACGT]+$/.test(sequence)) return undefined;
  return sequence;
}

function roundPrimerStat(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function formatPrimerStat(value: number | null | undefined, decimals = 2): string {
  if (value == null || !Number.isFinite(value)) return "";
  const rounded = roundPrimerStat(value, decimals);
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(decimals).replace(/\.?0+$/, "");
}

function computePrimerStatsFromSequence(sequence: unknown): PrimerStats | null {
  const normalized = normalizePrimerStatsSequence(sequence);
  if (!normalized) return null;
  const counts = normalized.split("").reduce(
    (acc, base) => {
      if (base === "A") acc.a += 1;
      if (base === "C") acc.c += 1;
      if (base === "G") acc.g += 1;
      if (base === "T") acc.t += 1;
      return acc;
    },
    { a: 0, c: 0, g: 0, t: 0 }
  );
  const length = normalized.length;
  const gcCount = counts.g + counts.c;
  const gcContent = (gcCount / length) * 100;
  const tm =
    length < 14
      ? 2 * (counts.a + counts.t) + 4 * gcCount
      : 64.9 + (41 * (gcCount - 16.4)) / length;
  const mw = counts.a * 313.21 + counts.t * 304.2 + counts.c * 289.18 + counts.g * 329.21 - 61.96;
  return {
    primerLength: length,
    primerGcContent: roundPrimerStat(gcContent, 2),
    primerTm: roundPrimerStat(tm, 2),
    primerMw: roundPrimerStat(mw, 2),
  };
}

function reverseComplementDna(sequence: string): string {
  const complements: Record<string, string> = {
    A: "T",
    C: "G",
    G: "C",
    T: "A",
    U: "A",
  };
  return sequence
    .toUpperCase()
    .split("")
    .reverse()
    .map((base) => complements[base] ?? "N")
    .join("");
}

function findSubsequenceMatches(sequence: string, subsequence: string): number[] {
  if (!sequence || !subsequence) return [];
  const matches: number[] = [];
  let fromIndex = 0;
  while (fromIndex < sequence.length) {
    const foundAt = sequence.indexOf(subsequence, fromIndex);
    if (foundAt === -1) break;
    matches.push(foundAt);
    fromIndex = foundAt + 1;
  }
  return matches;
}

function findPrimerBindingSites(plasmidSequence: string, primerSequence: string) {
  const normalizedPlasmid = plasmidSequence.replace(/\s+/g, "").toUpperCase();
  const normalizedPrimer = normalizePrimerStatsSequence(primerSequence);
  if (!normalizedPlasmid || !normalizedPrimer || normalizedPrimer.length > normalizedPlasmid.length) return [];

  const forwardMatches = findSubsequenceMatches(normalizedPlasmid, normalizedPrimer).map((start) => ({
    start,
    end: start + normalizedPrimer.length,
    direction: 1 as const,
  }));

  const reversePrimer = reverseComplementDna(normalizedPrimer);
  const reverseMatches =
    reversePrimer === normalizedPrimer
      ? []
      : findSubsequenceMatches(normalizedPlasmid, reversePrimer).map((start) => ({
          start,
          end: start + normalizedPrimer.length,
          direction: -1 as const,
        }));

  const deduped = new Map<string, { start: number; end: number; direction: 1 | -1 }>();
  [...forwardMatches, ...reverseMatches].forEach((match) => {
    deduped.set(`${match.start}:${match.end}:${match.direction}`, match);
  });
  return Array.from(deduped.values()).sort((left, right) => left.start - right.start || left.direction - right.direction);
}

function inferDefaultParentRelation(parentKind: string | undefined, childKind: string) {
  const normalizedParent = (parentKind ?? "").trim().toLowerCase();
  const normalizedChild = childKind.trim().toLowerCase();
  if (normalizedParent === "primers" && normalizedChild === "plasmid") {
    return "feeds into";
  }
  if (normalizedParent === "protein" && normalizedChild === "protein preparation") {
    return "prepared as";
  }
  return "";
}

function isPrimerKind(kind: string | null | undefined) {
  const normalized = (kind ?? "").trim().toLowerCase();
  return normalized === "primers" || normalized === "primer";
}

function isPlasmidKind(kind: string | null | undefined) {
  return (kind ?? "").trim().toLowerCase() === "plasmid";
}

function canUseAsChildCandidate(
  candidateChildId: number,
  editingId: number | null,
  currentKind: string,
  kindById: Map<number, string>,
  parentsByChild: Map<number, number[]>
) {
  if (editingId != null && candidateChildId === editingId) return false;
  const parentStage = getHierarchyStage(currentKind);
  const childStage = getHierarchyStage(kindById.get(candidateChildId) ?? "");
  if (parentStage != null && (childStage == null || childStage <= parentStage)) return false;
  if (editingId != null && wouldCreateHierarchyCycle(parentsByChild, editingId, candidateChildId)) return false;
  return true;
}

function applyNormalizedParentLinksToMetadata(
  base: Record<string, unknown> | null | undefined,
  normalizedParentLinks: Array<{ parentRegistryId: number; relation?: string }>
) {
  const next: Record<string, unknown> = { ...(base ?? {}) };
  if (normalizedParentLinks.length > 0) {
    next.parentRegistryIds = normalizedParentLinks.map((link) => link.parentRegistryId);
    next.parentLinks = normalizedParentLinks.map((link) => ({
      parentRegistryId: link.parentRegistryId,
      ...(link.relation ? { relation: link.relation } : {})
    }));
  } else {
    delete (next as { parentRegistryIds?: unknown }).parentRegistryIds;
    delete (next as { parentLinks?: unknown }).parentLinks;
  }
  const uniqueRelations = Array.from(
    new Set(normalizedParentLinks.map((link) => link.relation).filter((relation): relation is string => Boolean(relation)))
  );
  if (uniqueRelations.length === 1) {
    next.parentRelation = uniqueRelations[0];
  } else {
    delete (next as { parentRelation?: unknown }).parentRelation;
  }
  delete (next as { parentRegistryId?: unknown }).parentRegistryId;
  return Object.keys(next).length > 0 ? next : null;
}

function renderPrimerSequenceWithBaseColors(sequence: string) {
  return (
    <code className="registry-primer-sequence" aria-label="Primer sequence">
      {sequence.split("").map((base, index) => (
        <span
          key={`primer-base-${index}`}
          className={`registry-primer-base ${PRIMER_BASE_CLASS_BY_NT[base] ?? "registry-primer-base-other"}`}
        >
          {base}
        </span>
      ))}
    </code>
  );
}

function buildSeqVizAnnotationId(
  annotation: { name?: string; start?: number; end?: number; type?: string; direction?: number },
  index: number
) {
  const safeType =
    (annotation.type ?? "feature")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "feature";
  const safeName =
    (annotation.name ?? "item")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "item";
  const start = Number.isFinite(Number(annotation.start)) ? Math.floor(Number(annotation.start)) : 0;
  const end = Number.isFinite(Number(annotation.end)) ? Math.floor(Number(annotation.end)) : 0;
  const direction = annotation.direction === -1 ? "r" : annotation.direction === 1 ? "f" : "u";
  return `seqviz-${safeType}-${safeName}-${start}-${end}-${direction}-${index}`;
}

function getDirectionLabel(direction?: number) {
  if (direction === -1) return "reverse";
  if (direction === 1) return "forward";
  return "unspecified";
}

function getCircularAnnotationLabel(name: string) {
  const normalized = name.trim();
  if (normalized.length <= CIRCULAR_LABEL_MAX_CHARS) return normalized;
  return `${normalized.slice(0, CIRCULAR_LABEL_MAX_CHARS - 1).trimEnd()}…`;
}

function getRegistryTablePreferencesStorageKey(userId: number | null) {
  return `labbook.registryTablePreferences.${userId ?? "guest"}`;
}

function parseStoredRegistryTablePreferences(raw: string | null): RegistryTablePreferencesState {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as { version?: number; tabs?: unknown } | null;
    if (!parsed || parsed.version !== REGISTRY_TABLE_PREFERENCES_VERSION || !parsed.tabs || typeof parsed.tabs !== "object") {
      return {};
    }
    const tabs = parsed.tabs as Record<string, unknown>;
    return Object.fromEntries(
      Object.entries(tabs).map(([key, value]) => {
        const order = Array.isArray((value as RegistryTableColumnPreference | null)?.order)
          ? (value as RegistryTableColumnPreference).order.filter((entry): entry is string => typeof entry === "string")
          : [];
        const hidden = Array.isArray((value as RegistryTableColumnPreference | null)?.hidden)
          ? (value as RegistryTableColumnPreference).hidden.filter((entry): entry is string => typeof entry === "string")
          : [];
        const widthsRaw =
          (value as RegistryTableColumnPreference | null)?.widths &&
          typeof (value as RegistryTableColumnPreference).widths === "object" &&
          !Array.isArray((value as RegistryTableColumnPreference).widths)
            ? ((value as RegistryTableColumnPreference).widths as Record<string, number>)
            : {};
        const widths = Object.fromEntries(
          Object.entries(widthsRaw).filter(
            ([columnId, width]) => typeof columnId === "string" && Number.isFinite(width) && width >= 40 && width <= 2000
          )
        );
        return [key, { order, hidden, widths }];
      })
    );
  } catch {
    return {};
  }
}

function serializeRegistryTablePreferences(preferences: RegistryTablePreferencesState) {
  return JSON.stringify({
    version: REGISTRY_TABLE_PREFERENCES_VERSION,
    tabs: preferences
  });
}

function arraysEqual<T>(left: T[], right: T[]) {
  if (left.length !== right.length) return false;
  return left.every((value, index) => value === right[index]);
}

function getRegistryTableColumnResizeMinWidth(column: RegistryTableColumnDef) {
  if (column.id === "name") return 160;
  if (column.id === "actions") return 132;
  if (column.wrap) return 110;
  return 72;
}

function getPlasmidMapAttachmentCandidates(list: Attachment[]) {
  // Prefer GenBank-style files because they most reliably preserve primer_bind features.
  const supportedExts = [".gb", ".gbk", ".genbank", ".ape", ".dna", ".fa", ".fasta", ".fna", ".seq", ".txt"];
  const byExt = (fileName: string) => fileName.toLowerCase().match(/\.[a-z0-9]+$/)?.[0] ?? "";
  const picked = new Set<number>();
  const ordered: Attachment[] = [];
  for (const ext of supportedExts) {
    for (const attachment of list) {
      if (picked.has(attachment.id)) continue;
      if (byExt(attachment.fileName) !== ext) continue;
      picked.add(attachment.id);
      ordered.push(attachment);
    }
  }
  return ordered;
}

function shouldFallbackToClientSeqVizParser(error: unknown) {
  if (!(error instanceof Error)) return true;
  if (/\b401\b|\b403\b|unauthorized|forbidden/i.test(error.message)) {
    return false;
  }
  return true;
}

function normalizeMapAnnotations(
  annotations: Array<{
    id?: string;
    name?: string;
    start?: number;
    end?: number;
    direction?: number;
    color?: string;
    type?: string;
    primerSequence?: string;
    primer5?: string;
    primer3?: string;
    notes?: string;
  }>,
  seqLength: number
) {
  return annotations
    .map((annotation, index) => {
      const rawStart = Number(annotation.start);
      const rawEnd = Number(annotation.end);
      if (!Number.isFinite(rawStart) || !Number.isFinite(rawEnd)) return null;
      if (seqLength <= 0) return null;
      const start = Math.max(0, Math.min(seqLength - 1, Math.floor(rawStart)));
      const end = Math.max(start + 1, Math.min(seqLength, Math.floor(rawEnd)));
      const type = typeof annotation.type === "string" ? annotation.type : undefined;
      const id =
        typeof annotation.id === "string" && annotation.id.trim()
          ? annotation.id.trim()
          : buildSeqVizAnnotationId(
              {
                name: annotation.name,
                start,
                end,
                type,
                direction: annotation.direction,
              },
              index
            );
      const isPrimer = isPrimerAnnotationType(type, annotation.name);
      return {
        id,
        name: String(annotation.name ?? `feature-${index + 1}`),
        start,
        end,
        direction: annotation.direction,
        color: isPrimer ? PRIMER_ANNOTATION_COLOR : annotation.color,
        type,
        primerSequence: normalizePrimerSequence(annotation.primerSequence),
        primer5: typeof annotation.primer5 === "string" ? annotation.primer5 : undefined,
        primer3: typeof annotation.primer3 === "string" ? annotation.primer3 : undefined,
        notes: typeof annotation.notes === "string" ? annotation.notes : undefined,
      };
    })
    .filter((annotation): annotation is NonNullable<typeof annotation> => annotation != null);
}

function countPrimerSequences(annotations: SeqVizPayload["annotations"]) {
  let primerCount = 0;
  let withSequenceCount = 0;
  for (const annotation of annotations) {
    if (!isPrimerAnnotationType(annotation.type, annotation.name)) continue;
    primerCount += 1;
    if (normalizePrimerSequence(annotation.primerSequence)) {
      withSequenceCount += 1;
    }
  }
  return { primerCount, withSequenceCount };
}

type PlasmidMapCandidateScore = {
  withSequenceCount: number;
  primerCount: number;
  annotationCount: number;
  candidateIndex: number;
};

function getPlasmidMapCandidateScore(map: PlasmidMapData, candidateIndex: number): PlasmidMapCandidateScore {
  const { primerCount, withSequenceCount } = countPrimerSequences(map.annotations);
  return {
    withSequenceCount,
    primerCount,
    annotationCount: map.annotations.length,
    candidateIndex,
  };
}

function isBetterPlasmidMapCandidateScore(next: PlasmidMapCandidateScore, current: PlasmidMapCandidateScore | null) {
  if (!current) return true;
  if (next.withSequenceCount !== current.withSequenceCount) {
    return next.withSequenceCount > current.withSequenceCount;
  }
  if (next.primerCount !== current.primerCount) {
    return next.primerCount > current.primerCount;
  }
  if (next.annotationCount !== current.annotationCount) {
    return next.annotationCount > current.annotationCount;
  }
  return next.candidateIndex < current.candidateIndex;
}

function isGenBankLikeName(fileName: string) {
  return /\.(gb|gbk|genbank|ape)$/i.test(fileName);
}

const SEQUENCE_MAP_FILE_ACCEPT = ".dna,.gb,.gbk,.genbank,.ape,.fa,.fasta,.fna,.seq,.txt";
const SEQUENCE_MAP_FILE_LABEL = ".dna, .gb, .gbk, .genbank, .ape, FASTA, or raw sequence";

function isSequenceMapFileName(fileName: string) {
  return /\.(dna|gb|gbk|genbank|ape|fa|fasta|fna|seq|txt)$/i.test(fileName);
}

function normalizeLocationRanges(location: string): Array<{ start: number; end: number }> {
  const ranges: Array<{ start: number; end: number }> = [];
  for (const match of location.matchAll(/(\d+)\.\.(\d+)/g)) {
    const start = Number(match[1]);
    const end = Number(match[2]);
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    ranges.push({ start: Math.min(start, end), end: Math.max(start, end) });
  }
  if (ranges.length === 0) {
    const single = location.trim().match(/^(\d+)$/);
    if (single) {
      const pos = Number(single[1]);
      if (Number.isFinite(pos)) ranges.push({ start: pos, end: pos });
    }
  }
  return ranges;
}

function sanitizeQualifierValue(value: string): string {
  const trimmed = value.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    return trimmed.slice(1, -1).trim();
  }
  if (trimmed.startsWith('"')) return trimmed.slice(1).trim();
  if (trimmed.endsWith('"')) return trimmed.slice(0, -1).trim();
  return trimmed;
}

function pickGenBankAnnotationName(
  featureType: string,
  qualifiers: Record<string, string>,
  index: number
) {
  const preferred = ["label", "gene", "product", "locus_tag", "name"];
  for (const key of preferred) {
    const value = qualifiers[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  const note = qualifiers.note;
  if (typeof note === "string" && note.trim() && !/^plannotate$/i.test(note.trim())) {
    return note.trim();
  }
  return `${featureType || "feature"} ${index + 1}`;
}

function parseGenBankToSeqVizPayload(content: string, fileName: string): SeqVizPayload {
  const locusMatch = content.match(/^LOCUS\s+(\S+)/m);
  const originMatch = content.match(/ORIGIN\s*\n([\s\S]*?)\/\//);
  const seq = (originMatch?.[1] || "").replace(/[\s0-9]/g, "").toUpperCase();
  if (!seq) {
    throw new Error("No sequence found in attachment.");
  }

  const featuresSectionMatch = content.match(/FEATURES\s+Location\/Qualifiers([\s\S]*?)ORIGIN/m);
  const featureLines = (featuresSectionMatch?.[1] || "").split(/\r?\n/);
  const annotations: Array<{
    id: string;
    name: string;
    start: number;
    end: number;
    direction: number;
    color?: string;
    type: string;
    primerSequence?: string;
  }> = [];
  let currentFeature: { type: string; location: string; qualifiers: Record<string, string> } | null = null;
  let currentQualifier: string | null = null;
  let currentQualifierValue = "";

  const flushQualifier = () => {
    if (!currentFeature || !currentQualifier) return;
    currentFeature.qualifiers[currentQualifier] = sanitizeQualifierValue(currentQualifierValue);
    currentQualifier = null;
    currentQualifierValue = "";
  };

  const flushFeature = () => {
    if (!currentFeature) return;
    flushQualifier();
    const ranges = normalizeLocationRanges(currentFeature.location);
    if (ranges.length > 0) {
      const minStart = Math.min(...ranges.map((range) => range.start));
      const maxEnd = Math.max(...ranges.map((range) => range.end));
      const name = pickGenBankAnnotationName(currentFeature.type, currentFeature.qualifiers, annotations.length);
      const type = currentFeature.type || "feature";
      const isPrimer = isPrimerAnnotationType(type, name);
      const primerSequence = isPrimer
        ? normalizePrimerSequence(
            currentFeature.qualifiers.primer ??
              currentFeature.qualifiers.sequence ??
              currentFeature.qualifiers.note
          )
        : undefined;
      const start = Math.max(0, minStart - 1);
      const end = Math.max(1, maxEnd);
      annotations.push({
        id: buildSeqVizAnnotationId(
          {
            name,
            start,
            end,
            type,
            direction: /complement/i.test(currentFeature.location) ? -1 : 1,
          },
          annotations.length
        ),
        name,
        start,
        end,
        direction: /complement/i.test(currentFeature.location) ? -1 : 1,
        color: isPrimer ? PRIMER_ANNOTATION_COLOR : undefined,
        type,
        primerSequence,
      });
    }
    currentFeature = null;
  };

  for (const line of featureLines) {
    const featureMatch = line.match(/^\s{5}(\S+)\s+(.+)$/);
    if (featureMatch) {
      flushFeature();
      currentFeature = {
        type: featureMatch[1],
        location: featureMatch[2].trim(),
        qualifiers: {},
      };
      continue;
    }

    if (!currentFeature) continue;

    const qualifierMatch = line.match(/^\s{21}\/([^=]+)(?:=(.*))?$/);
    if (qualifierMatch) {
      flushQualifier();
      currentQualifier = qualifierMatch[1].trim();
      currentQualifierValue = qualifierMatch[2] ?? "";
      continue;
    }

    if (currentQualifier && /^\s{21}\S/.test(line)) {
      currentQualifierValue += line.trim();
    }
  }
  flushFeature();

  return {
    ok: true,
    source: "genbank",
    name: (locusMatch?.[1] || fileName || "Plasmid").trim(),
    seq,
    type: "dna",
    annotations: normalizeMapAnnotations(annotations, seq.length),
  };
}

async function parseAttachmentToSeqVizPayload(itemId: number, attachment: Attachment): Promise<SeqVizPayload> {
  const blob = await downloadRegistryAttachment(itemId, attachment.id);
  const source = await blob.arrayBuffer();
  if (source.byteLength === 0) {
    throw new Error("Attachment file is empty.");
  }
  const isSnapgene = /\.dna$/i.test(attachment.fileName);
  if (!isSnapgene && isGenBankLikeName(attachment.fileName)) {
    const text = await blob.text();
    try {
      return parseGenBankToSeqVizPayload(text, attachment.fileName);
    } catch {
      // Fallback parser for non-standard GenBank variants.
    }
  }

  // seqparse requires a non-empty text input even for .dna files parsed via `source`.
  const input = isSnapgene ? "__snapgene__" : await blob.text();
  const parsed = (await seqparse(input, {
    fileName: attachment.fileName,
    source,
  })) as {
    name?: string;
    seq?: string;
    type?: "dna" | "rna" | "aa" | "unknown";
    annotations?: Array<{
      id?: string;
      name?: string;
      start?: number;
      end?: number;
      direction?: number;
      color?: string;
      type?: string;
      primerSequence?: string;
    }>;
  };
  const seq = String(parsed.seq ?? "").replace(/\s+/g, "").toUpperCase();
  if (!seq) throw new Error("No sequence found in attachment.");

  const parsedAnnotations = normalizeMapAnnotations(parsed.annotations ?? [], seq.length);
  const allPlannotate =
    parsedAnnotations.length > 0 && parsedAnnotations.every((annotation) => /^plannotate$/i.test(annotation.name));
  const annotations = allPlannotate
    ? parsedAnnotations.map((annotation, index) => ({
        ...annotation,
        name: `${annotation.type || "feature"} ${index + 1}`,
      }))
    : parsedAnnotations;

  return {
    ok: true,
    source: isSnapgene ? "snapgene" : "genbank",
    name: String(parsed.name ?? attachment.fileName ?? "Plasmid"),
    seq,
    type: parsed.type ?? "dna",
    annotations,
  };
}

function FloatingField({
  label,
  value,
  onChange,
  as = "input",
  type = "text",
  rows = 3,
  list,
  className,
  children
}: FloatingFieldProps) {
  const hasValue = value.trim() !== "";
  const isTextarea = as === "textarea";
  const isShortField =
    !isTextarea &&
    /^(# Aliquots|A260\/A280|Aliquot size|Applied volume|Blot force|Blot time|Concentration|Dose|GC content|Hole size|Humidity|Length|Magnification|Mesh size|Movies collected|MW|Pixel size|Scale|Temperature|Thickness|Tm|Total volume|Volume|Yield)/i.test(label);
  const isCompactField =
    !isTextarea &&
    /^(Aliquot|Company|DOI|Harvest date|Location|Lot number|Media|OD induction|Oligo ID|Prepped on|Purification|Session ID|Species|Start date|Status|Type|Year)$/i.test(label);
  const layoutClass = isShortField ? " registry-short-field" : isCompactField ? " registry-compact-field" : "";
  const fieldClassName = `${className ? ` ${className}` : ""}${layoutClass}`;
  if (as === "select") {
    return (
      <label className={`select-field${fieldClassName}`}>
        <span className="select-label">{label}</span>
        <select value={value} onChange={onChange}>
          {children}
        </select>
      </label>
    );
  }
  return (
    <label className={`float-field${fieldClassName}`} data-has-value={hasValue}>
      {as === "textarea" ? (
        <textarea value={value} onChange={onChange} rows={rows} placeholder=" " />
      ) : (
        <input value={value} onChange={onChange} placeholder=" " type={type} list={list} />
      )}
      <span>{label}</span>
    </label>
  );
}

export default function Registry({
  userId,
  items,
  lookupItems,
  total,
  kindCounts,
  page,
  pageSize,
  query,
  activeTab,
  isAdmin,
  showMineOnly,
  showAttachmentsOnly,
  onQueryChange,
  onTabChange,
  onShowMineOnlyChange,
  onShowAttachmentsOnlyChange,
  onPageChange,
  onCreate,
  onUpdate,
  onDelete,
  onUploadAttachment,
  onSelectionChange,
  onOpenNotebookEntry,
  onOpenSequenceWorkspace,
  createOpen,
  onOpenCreate,
  onCloseCreate,
  onOpenChat
}: RegistryProps) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState(kinds[0]);
  const [description, setDescription] = useState("");
  const [plasmidId, setPlasmidId] = useState("");
  const [plasmidInsert, setPlasmidInsert] = useState("");
  const [backbone, setBackbone] = useState("");
  const [resistance, setResistance] = useState<string[]>([]);
  const [status, setStatus] = useState("");
  const [location, setLocation] = useState("");
  const [primers, setPrimers] = useState("");
  const [concentration, setConcentration] = useState("");
  const [sequenced, setSequenced] = useState(false);
  const [sequenceAA, setSequenceAA] = useState("");
  const [plasmidDnaSequence, setPlasmidDnaSequence] = useState("");
  const [proteinSequence, setProteinSequence] = useState("");
  const [proteinChains, setProteinChains] = useState<ProteinChainRow[]>([{ name: "", sequence: "" }]);
  const [comments, setComments] = useState("");
  const [uniprotId, setUniprotId] = useState("");
  const [complexMembers, setComplexMembers] = useState<ComplexMemberRow[]>([]);
  const [domains, setDomains] = useState<DomainRow[]>([]);
  const [domainsAutoSource, setDomainsAutoSource] = useState<string | null>(null);
  const [constructs, setConstructs] = useState<ConstructRow[]>([]);
  const [keyResidues, setKeyResidues] = useState<TrackItemRow[]>([]);
  const [mutations, setMutations] = useState<TrackItemRow[]>([]);
  const [crosslinks, setCrosslinks] = useState<TrackItemRow[]>([]);
  const [interactions, setInteractions] = useState<TrackItemRow[]>([]);
  const [aliquotLabel, setAliquotLabel] = useState("");
  const [concentrationMgMl, setConcentrationMgMl] = useState("");
  const [concentrationUm, setConcentrationUm] = useState("");
  const [a260a280, setA260a280] = useState("");
  const [molecularWeightDa, setMolecularWeightDa] = useState("");
  const [molarExtinctionCoeff, setMolarExtinctionCoeff] = useState("");
  const [storageBuffer, setStorageBuffer] = useState("");
  const [aliquotSizeUl, setAliquotSizeUl] = useState("");
  const [proteinRefId, setProteinRefId] = useState("");
  const [plasmidRefId, setPlasmidRefId] = useState("");
  const [expressionSystem, setExpressionSystem] = useState("");
  const [species, setSpecies] = useState("");
  const [available, setAvailable] = useState(false);
  const [preppedBy, setPreppedBy] = useState("");
  const [preppedOn, setPreppedOn] = useState("");
  const [aliquotCount, setAliquotCount] = useState("");
  const [expressionPlasmidRefId, setExpressionPlasmidRefId] = useState("");
  const [expressionStrain, setExpressionStrain] = useState("");
  const [virusRefId, setVirusRefId] = useState("");
  const [virusVolume, setVirusVolume] = useState("");
  const [startDate, setStartDate] = useState("");
  const [harvestDate, setHarvestDate] = useState("");
  const [volumePerFlaskL, setVolumePerFlaskL] = useState("");
  const [media, setMedia] = useState("");
  const [totalVolumeL, setTotalVolumeL] = useState("");
  const [iptgMm, setIptgMm] = useState("");
  const [odInduction, setOdInduction] = useState("");
  const [temperature, setTemperature] = useState("");
  const [inductionTime, setInductionTime] = useState("");
  const [aliquot, setAliquot] = useState("");
  const [yfpAtHarvest, setYfpAtHarvest] = useState("");
  const [purified, setPurified] = useState(false);
  const [expressionComment, setExpressionComment] = useState("");
  const [primerId, setPrimerId] = useState("");
  const [primerType, setPrimerType] = useState("");
  const [primerSequence, setPrimerSequence] = useState("");
  const [primerLength, setPrimerLength] = useState("");
  const [primerMw, setPrimerMw] = useState("");
  const [primerGcContent, setPrimerGcContent] = useState("");
  const [primerTm, setPrimerTm] = useState("");
  const [primerCompany, setPrimerCompany] = useState("");
  const [primerPurification, setPrimerPurification] = useState("");
  const [primerScaleUmol, setPrimerScaleUmol] = useState("");
  const [primerYieldUg, setPrimerYieldUg] = useState("");
  const [primerYieldNmol, setPrimerYieldNmol] = useState("");
  const [primerConcentrationUm, setPrimerConcentrationUm] = useState("");
  const [primerConcentrationNgUl, setPrimerConcentrationNgUl] = useState("");
  const [primerComment, setPrimerComment] = useState("");
  const [gridId, setGridId] = useState("");
  const [gridProject, setGridProject] = useState("");
  const [gridType, setGridType] = useState("");
  const [gridMaterial, setGridMaterial] = useState("");
  const [gridMeshSize, setGridMeshSize] = useState("");
  const [gridHoleSize, setGridHoleSize] = useState("");
  const [gridThickness, setGridThickness] = useState("");
  const [gridLotNumber, setGridLotNumber] = useState("");
  const [gridStorageLocation, setGridStorageLocation] = useState("");
  const [gridStatus, setGridStatus] = useState("");
  const [sampleRefId, setSampleRefId] = useState("");
  const [sampleConcentration, setSampleConcentration] = useState("");
  const [sampleBuffer, setSampleBuffer] = useState("");
  const [sampleAdditives, setSampleAdditives] = useState("");
  const [appliedVolumeUl, setAppliedVolumeUl] = useState("");
  const [blotTimeS, setBlotTimeS] = useState("");
  const [blotForce, setBlotForce] = useState("");
  const [humidityPercent, setHumidityPercent] = useState("");
  const [temperatureC, setTemperatureC] = useState("");
  const [plungeMedium, setPlungeMedium] = useState("");
  const [glowDischarge, setGlowDischarge] = useState("");
  const [iceQuality, setIceQuality] = useState("");
  const [microscope, setMicroscope] = useState("");
  const [sessionId, setSessionId] = useState("");
  const [magnification, setMagnification] = useState("");
  const [pixelSizeA, setPixelSizeA] = useState("");
  const [defocusRange, setDefocusRange] = useState("");
  const [doseEPerA2, setDoseEPerA2] = useState("");
  const [moviesCollected, setMoviesCollected] = useState("");
  const [screeningNotes, setScreeningNotes] = useState("");
  const [bestAreas, setBestAreas] = useState("");
  const [issues, setIssues] = useState("");
  const [linkedDatasets, setLinkedDatasets] = useState("");
  const [linkedReports, setLinkedReports] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [snapgeneStatus, setSnapgeneStatus] = useState<string | null>(null);
  const [snapgeneError, setSnapgeneError] = useState<string | null>(null);
  const [snapgeneFile, setSnapgeneFile] = useState<File | null>(null);
  const [encodedProteins, setEncodedProteins] = useState<EncodedProtein[]>([]);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [metadataSummaryOpen, setMetadataSummaryOpen] = useState(true);
  const [plasmidMapOpen, setPlasmidMapOpen] = useState(true);
  const [hierarchySummaryOpen, setHierarchySummaryOpen] = useState(true);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [entryLinks, setEntryLinks] = useState<RegistryEntryLink[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [viewerMode, setViewerMode] = useState<RegistryViewerMode>("split");
  const [sortMode, setSortMode] = useState<RegistrySortMode>("newest");
  const [columnEditorOpen, setColumnEditorOpen] = useState(false);
  const [splitRatio, setSplitRatio] = useState(REGISTRY_SPLIT_DEFAULT_RATIO);
  const [isSplitResizing, setIsSplitResizing] = useState(false);
  const [selectedRegistryId, setSelectedRegistryId] = useState<number | null>(null);
  const [selectedRegistryLinks, setSelectedRegistryLinks] = useState<RegistryEntryLink[]>([]);
  const [selectedRegistryLinksLoading, setSelectedRegistryLinksLoading] = useState(false);
  const [linkedNotebookPopupItem, setLinkedNotebookPopupItem] = useState<RegistryItem | null>(null);
  const [linkedNotebookPopupLinks, setLinkedNotebookPopupLinks] = useState<RegistryEntryLink[]>([]);
  const [linkedNotebookPopupLoading, setLinkedNotebookPopupLoading] = useState(false);
  const [selectedRegistryAttachments, setSelectedRegistryAttachments] = useState<Attachment[]>([]);
  const [selectedRegistryAttachmentsLoading, setSelectedRegistryAttachmentsLoading] = useState(false);
  const [selectedPlasmidMap, setSelectedPlasmidMap] = useState<PlasmidMapData | null>(null);
  const [selectedPlasmidMapLoading, setSelectedPlasmidMapLoading] = useState(false);
  const [selectedPlasmidMapError, setSelectedPlasmidMapError] = useState<string | null>(null);
  const [selectedPrimerMapPlasmidId, setSelectedPrimerMapPlasmidId] = useState<number | null>(null);
  const [selectedPrimerFocusSelection, setSelectedPrimerFocusSelection] = useState<SeqVizSelection | undefined>(undefined);
  const [selectedLinearPrimerTooltipId, setSelectedLinearPrimerTooltipId] = useState<string | null>(null);
  const [plasmidMapTooltip, setPlasmidMapTooltip] = useState<MapHoverTooltipState | null>(null);
  const plasmidMapTooltipRef = useRef<HTMLDivElement | null>(null);
  const plasmidMapTooltipSizeRef = useRef<{ width: number; height: number }>({ width: 260, height: 90 });
  const plasmidMapCacheRef = useRef<Map<number, PlasmidMapData>>(new Map());
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const splitResizeStateRef = useRef<{ pointerId: number } | null>(null);
  const columnEditorButtonRef = useRef<HTMLButtonElement | null>(null);
  const columnEditorPopupRef = useRef<HTMLDivElement | null>(null);
  const [treeItems, setTreeItems] = useState<RegistryItem[]>([]);
  const [treeLoading, setTreeLoading] = useState(false);
  const [treeLoadError, setTreeLoadError] = useState<string | null>(null);
  const [parentLinks, setParentLinks] = useState<ParentLink[]>([]);
  const [childLinks, setChildLinks] = useState<ChildLink[]>([]);
  const [parentCandidateId, setParentCandidateId] = useState("");
  const [childCandidateId, setChildCandidateId] = useState("");
  const [connectionPickerMode, setConnectionPickerMode] = useState<"parent" | "child" | null>(null);
  const [connectionQuery, setConnectionQuery] = useState("");
  const [connectionActiveIndex, setConnectionActiveIndex] = useState(0);
  const initialPrimerChildIdsRef = useRef<number[]>([]);
  const [isPublicEntry, setIsPublicEntry] = useState(false);
  const [registryShareOpen, setRegistryShareOpen] = useState(false);
  const [registryShareTarget, setRegistryShareTarget] = useState<RegistryItem | null>(null);
  const [registryShareUsers, setRegistryShareUsers] = useState<User[]>([]);
  const [registryShareSelectedUserIds, setRegistryShareSelectedUserIds] = useState<number[]>([]);
  const [registryShareAllUsers, setRegistryShareAllUsers] = useState(false);
  const [registrySharePickerOpen, setRegistrySharePickerOpen] = useState(false);
  const [registryShareItems, setRegistryShareItems] = useState<Share[]>([]);
  const [registryShareStatus, setRegistryShareStatus] = useState<string | null>(null);
  const registrySharePickerRef = useRef<HTMLDivElement | null>(null);
  const [paperImportStatus, setPaperImportStatus] = useState<string | null>(null);
  const [paperTitle, setPaperTitle] = useState("");
  const [paperAuthors, setPaperAuthors] = useState("");
  const [paperJournal, setPaperJournal] = useState("");
  const [paperYear, setPaperYear] = useState("");
  const [paperDoi, setPaperDoi] = useState("");
  const [paperUrl, setPaperUrl] = useState("");
  const [paperPdfUrl, setPaperPdfUrl] = useState("");
  const [paperAbstract, setPaperAbstract] = useState("");
  const [paperImportUrl, setPaperImportUrl] = useState("");
  const [paperImportDoi, setPaperImportDoi] = useState("");
  const registryTablePreferencesStorageKey = useMemo(() => getRegistryTablePreferencesStorageKey(userId), [userId]);
  const [registryTablePreferences, setRegistryTablePreferences] = useState<RegistryTablePreferencesState>(() =>
    parseStoredRegistryTablePreferences(localStorage.getItem(registryTablePreferencesStorageKey))
  );
  const registryTablePreferencesLoadedRef = useRef(false);
  const registryTablePreferencesHydratingRef = useRef(false);
  const tableColumnResizeStateRef = useRef<{
    pointerId: number;
    columnId: string;
    startX: number;
    startWidth: number;
  } | null>(null);

  const registrySharedUserIds = useMemo(() => new Set(registryShareItems.map((share) => share.userId)), [registryShareItems]);
  const registryShareCandidateUsers = useMemo(
    () =>
      registryShareUsers
        .filter((candidate) => candidate.id !== registryShareTarget?.createdByUserId)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [registryShareUsers, registryShareTarget?.createdByUserId]
  );
  const splitModeStyle =
    viewerMode === "split"
      ? ({
          ["--registry-table-panel-fr" as string]: `${splitRatio}fr`,
          ["--registry-hierarchy-panel-fr" as string]: `${1 - splitRatio}fr`
        } as React.CSSProperties)
      : undefined;

  useEffect(() => {
    registryTablePreferencesLoadedRef.current = false;
    setRegistryTablePreferences(parseStoredRegistryTablePreferences(localStorage.getItem(registryTablePreferencesStorageKey)));
    if (!userId) {
      registryTablePreferencesLoadedRef.current = true;
      return;
    }
    let cancelled = false;
    registryTablePreferencesHydratingRef.current = true;
    void fetchRegistryTablePreferences()
      .then((response) => {
        if (cancelled) return;
        const nextPreferences = response?.preferences ?? {};
        setRegistryTablePreferences(nextPreferences);
        localStorage.setItem(
          registryTablePreferencesStorageKey,
          serializeRegistryTablePreferences(nextPreferences)
        );
      })
      .catch(() => {
        // Keep local cached preferences if server preferences are unavailable.
      })
      .finally(() => {
        if (cancelled) return;
        registryTablePreferencesHydratingRef.current = false;
        registryTablePreferencesLoadedRef.current = true;
      });
    return () => {
      cancelled = true;
      registryTablePreferencesHydratingRef.current = false;
    };
  }, [registryTablePreferencesStorageKey]);

  useEffect(() => {
    localStorage.setItem(registryTablePreferencesStorageKey, serializeRegistryTablePreferences(registryTablePreferences));
  }, [registryTablePreferences, registryTablePreferencesStorageKey]);

  useEffect(() => {
    if (!userId || !registryTablePreferencesLoadedRef.current || registryTablePreferencesHydratingRef.current) return;
    const timeout = window.setTimeout(() => {
      void saveRegistryTablePreferences(registryTablePreferences).catch(() => {
        // Preserve local state if sync fails; a later change can retry.
      });
    }, 250);
    return () => window.clearTimeout(timeout);
  }, [registryTablePreferences, userId]);

  useEffect(() => {
    if (!registrySharePickerOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      const targetNode = event.target as Node | null;
      if (!targetNode) return;
      if (registrySharePickerRef.current?.contains(targetNode)) return;
      setRegistrySharePickerOpen(false);
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
    };
  }, [registrySharePickerOpen]);

  const downloadBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleDownloadAttachment = async (attachment: Attachment) => {
    if (!editingId) {
      setError("Select a registry item to download.");
      return;
    }
    try {
      const blob = await downloadRegistryAttachment(editingId, attachment.id);
      downloadBlob(blob, attachment.fileName);
    } catch (downloadError) {
      setError("Download failed.");
    }
  };

  const resetPaperDraft = () => {
    setPaperTitle("");
    setPaperAuthors("");
    setPaperJournal("");
    setPaperYear("");
    setPaperDoi("");
    setPaperUrl("");
    setPaperPdfUrl("");
    setPaperAbstract("");
  };

  const stripMarkup = (value: string) => value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

  const buildPaperOneLineSummary = (input: { title?: string; abstract?: string; journal?: string; year?: string }) => {
    const abstractText = input.abstract?.trim() ? stripMarkup(input.abstract) : "";
    if (abstractText) {
      const [firstSentence] = abstractText.split(/(?<=[.!?])\s+/);
      const summary = (firstSentence || abstractText).trim();
      if (summary.length <= 220) return summary;
      return `${summary.slice(0, 217).trimEnd()}...`;
    }
    const title = input.title?.trim() ?? "";
    if (!title) return "";
    const source = [input.journal?.trim(), input.year?.trim()].filter(Boolean).join(" ");
    return source ? `${title} (${source}).` : title;
  };

  const viewerItems = items;
  const sortedViewerItems = useMemo(() => {
    const sorted = [...viewerItems];
    const byCreatedAt = (item: RegistryItem) => {
      const value = Date.parse(item.createdAt);
      return Number.isFinite(value) ? value : 0;
    };

    if (sortMode === "oldest") {
      sorted.sort((left, right) => byCreatedAt(left) - byCreatedAt(right));
      return sorted;
    }
    if (sortMode === "name-asc") {
      sorted.sort((left, right) => left.name.localeCompare(right.name));
      return sorted;
    }
    if (sortMode === "name-desc") {
      sorted.sort((left, right) => right.name.localeCompare(left.name));
      return sorted;
    }

    sorted.sort((left, right) => byCreatedAt(right) - byCreatedAt(left));
    return sorted;
  }, [sortMode, viewerItems]);
  const itemsById = useMemo(() => new Map(items.map((item) => [item.id, item] as const)), [items]);

  const plasmidOptions = useMemo(() => items.filter((item) => item.kind === "Plasmid"), [items]);
  const theoreticalProteinOptions = useMemo(
    () => lookupItems.filter((item) => item.kind === "Protein"),
    [lookupItems]
  );
  const proteinOptions = useMemo(() => items.filter((item) => item.kind === "Protein preparation"), [items]);
  const virusOptions = useMemo(() => items.filter((item) => item.kind === "Virus"), [items]);
  const hierarchySourceItems = useMemo(
    () => (treeItems.length > 0 ? treeItems : items),
    [treeItems, items]
  );
  const { parentsByChild: hierarchyParentsByChild, childrenByParent: hierarchyChildrenByParent } = useMemo(
    () => buildHierarchyMaps(hierarchySourceItems),
    [hierarchySourceItems]
  );
  const hierarchyKindById = useMemo(() => {
    const map = new Map<number, string>();
    hierarchySourceItems.forEach((item) => map.set(item.id, item.kind));
    return map;
  }, [hierarchySourceItems]);
  const selectedParentIds = useMemo(
    () => new Set(parentLinks.map((link) => link.parentRegistryId)),
    [parentLinks]
  );
  const selectedChildIds = useMemo(
    () => new Set(childLinks.map((link) => link.childRegistryId)),
    [childLinks]
  );
  const parentCandidates = useMemo(
    () =>
      hierarchySourceItems
        .filter((item) => !selectedParentIds.has(item.id))
        .filter((item) => canUseAsParentCandidate(item.id, editingId, kind, hierarchyKindById, hierarchyParentsByChild))
        .sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind.localeCompare(b.kind))),
    [editingId, hierarchyKindById, hierarchyParentsByChild, hierarchySourceItems, kind, selectedParentIds]
  );
  const childCandidates = useMemo(
    () =>
      hierarchySourceItems
        .filter((item) => !selectedChildIds.has(item.id))
        .filter((item) => canUseAsChildCandidate(item.id, editingId, kind, hierarchyKindById, hierarchyParentsByChild))
        .sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind.localeCompare(b.kind))),
    [editingId, hierarchyKindById, hierarchyParentsByChild, hierarchySourceItems, kind, selectedChildIds]
  );
  const filteredConnectionCandidates = useMemo(() => {
    const candidates = connectionPickerMode === "parent" ? parentCandidates : childCandidates;
    const normalizedQuery = connectionQuery.trim().toLowerCase();
    if (!normalizedQuery) return candidates.slice(0, 8);
    return candidates
      .filter((candidate) => `${candidate.name} ${candidate.kind} ${candidate.id}`.toLowerCase().includes(normalizedQuery))
      .slice(0, 8);
  }, [childCandidates, connectionPickerMode, connectionQuery, parentCandidates]);

  const openConnectionPicker = (mode: "parent" | "child") => {
    setConnectionPickerMode(mode);
    setConnectionQuery("");
    setConnectionActiveIndex(0);
  };

  const closeConnectionPicker = () => {
    setConnectionPickerMode(null);
    setConnectionQuery("");
    setConnectionActiveIndex(0);
  };

  const confirmConnectionCandidate = (candidate: RegistryItem | undefined) => {
    if (!candidate || !connectionPickerMode) return;
    if (connectionPickerMode === "parent") {
      addParentLink(candidate.id);
    } else {
      addChildLink(candidate.id);
    }
    closeConnectionPicker();
  };
  const selectedHierarchyItem = useMemo(
    () =>
      selectedRegistryId != null
        ? hierarchySourceItems.find((item) => item.id === selectedRegistryId) ??
          viewerItems.find((item) => item.id === selectedRegistryId) ??
          null
        : null,
    [hierarchySourceItems, selectedRegistryId, viewerItems]
  );
  const selectedAncestorIds = useMemo(
    () => (selectedHierarchyItem ? buildHierarchyAncestors(hierarchyParentsByChild, selectedHierarchyItem.id) : []),
    [hierarchyParentsByChild, selectedHierarchyItem]
  );
  const selectedDescendantIds = useMemo(
    () => (selectedHierarchyItem ? buildHierarchyDescendants(hierarchyChildrenByParent, selectedHierarchyItem.id) : []),
    [hierarchyChildrenByParent, selectedHierarchyItem]
  );
  const selectedHierarchyIds = useMemo(
    () =>
      selectedHierarchyItem
        ? buildHierarchySelectionSet(hierarchyParentsByChild, hierarchyChildrenByParent, selectedHierarchyItem.id)
        : null,
    [hierarchyChildrenByParent, hierarchyParentsByChild, selectedHierarchyItem]
  );

  useEffect(() => {
    onSelectionChange?.(
      selectedHierarchyItem
        ? {
            id: selectedHierarchyItem.id,
            name: selectedHierarchyItem.name,
            kind: selectedHierarchyItem.kind
          }
        : null
    );
  }, [onSelectionChange, selectedHierarchyItem]);

  const hierarchyItemById = useMemo(() => {
    const map = new Map<number, RegistryItem>();
    hierarchySourceItems.forEach((item) => map.set(item.id, item));
    return map;
  }, [hierarchySourceItems]);
  const selectedPrimerChildPlasmidOptions = useMemo(() => {
    if (!selectedHierarchyItem || !isPrimerKind(selectedHierarchyItem.kind)) return [] as RegistryItem[];
    const childIds = hierarchyChildrenByParent.get(selectedHierarchyItem.id) ?? [];
    const options = childIds
      .map((childId) => hierarchyItemById.get(childId) ?? viewerItems.find((item) => item.id === childId) ?? null)
      .filter((item): item is RegistryItem => item != null && isPlasmidKind(item.kind));
    return options.sort((left, right) => left.name.localeCompare(right.name));
  }, [hierarchyChildrenByParent, hierarchyItemById, selectedHierarchyItem, viewerItems]);
  useEffect(() => {
    if (!selectedHierarchyItem || !isPrimerKind(selectedHierarchyItem.kind) || selectedPrimerChildPlasmidOptions.length === 0) {
      setSelectedPrimerMapPlasmidId(null);
      return;
    }
    const hasCurrent = selectedPrimerChildPlasmidOptions.some((item) => item.id === selectedPrimerMapPlasmidId);
    if (!hasCurrent) {
      setSelectedPrimerMapPlasmidId(selectedPrimerChildPlasmidOptions[0].id);
    }
  }, [selectedHierarchyItem, selectedPrimerChildPlasmidOptions, selectedPrimerMapPlasmidId]);
  const plasmidMapTargetItem = useMemo(() => {
    if (!selectedHierarchyItem) return null;
    if (isPlasmidKind(selectedHierarchyItem.kind)) return selectedHierarchyItem;
    if (isPrimerKind(selectedHierarchyItem.kind)) {
      if (selectedPrimerChildPlasmidOptions.length === 0) return null;
      return (
        selectedPrimerChildPlasmidOptions.find((item) => item.id === selectedPrimerMapPlasmidId) ??
        selectedPrimerChildPlasmidOptions[0]
      );
    }
    return null;
  }, [selectedHierarchyItem, selectedPrimerChildPlasmidOptions, selectedPrimerMapPlasmidId]);
  const canRenderPlasmidMapCard = Boolean(
    selectedHierarchyItem && (isPlasmidKind(selectedHierarchyItem.kind) || isPrimerKind(selectedHierarchyItem.kind))
  );
  const selectedLinkedPrimerParents = useMemo<LinkedPrimerParent[]>(() => {
    if (!plasmidMapTargetItem) return [];
    const links = parseParentLinks((plasmidMapTargetItem.metadata ?? null) as Record<string, unknown> | null);
    const parents: LinkedPrimerParent[] = [];
    links.forEach((link) => {
      const parentItem =
        hierarchyItemById.get(link.parentRegistryId) ??
        viewerItems.find((item) => item.id === link.parentRegistryId) ??
        null;
      if (!parentItem || !isPrimerKind(parentItem.kind)) return;
      const relation = link.relation?.trim();
      parents.push(relation ? { item: parentItem, relation } : { item: parentItem });
    });
    return parents;
  }, [hierarchyItemById, plasmidMapTargetItem, viewerItems]);
  const isPrimerSequenceFocusMode = Boolean(selectedHierarchyItem && isPrimerKind(selectedHierarchyItem.kind));
  const selectedFocusedPrimerAnnotations = useMemo(() => {
    if (!isPrimerSequenceFocusMode || !selectedHierarchyItem || !selectedPlasmidMap) return [] as SeqVizPayload["annotations"];
    const primerMeta =
      selectedHierarchyItem.metadata && typeof selectedHierarchyItem.metadata === "object"
        ? (selectedHierarchyItem.metadata as Record<string, unknown>)
        : {};
    const primerSequence = normalizePrimerStatsSequence(primerMeta.primerSequence);
    if (!primerSequence) return [];
    const primerLabel =
      selectedHierarchyItem.name ||
      (typeof primerMeta.primerId === "string" && primerMeta.primerId.trim() ? primerMeta.primerId.trim() : "Selected oligo");
    return findPrimerBindingSites(selectedPlasmidMap.seq, primerSequence).map((match, index) => ({
      id: `focused-primer-${selectedHierarchyItem.id}-${match.start}-${match.end}-${match.direction}-${index}`,
      name: `${primerLabel} (selected oligo)`,
      start: match.start,
      end: match.end,
      direction: match.direction,
      color: PRIMER_ANNOTATION_COLOR,
      type: "primer_bind",
      primerSequence,
    }));
  }, [isPrimerSequenceFocusMode, selectedHierarchyItem, selectedPlasmidMap]);
  const selectedFocusedPrimerLocationsLabel = useMemo(() => {
    if (selectedFocusedPrimerAnnotations.length === 0) return "";
    const positions = selectedFocusedPrimerAnnotations
      .map((annotation) => {
        const start = annotation.start + 1;
        const end = annotation.end;
        const strand = annotation.direction === -1 ? "reverse" : annotation.direction === 1 ? "forward" : "unspecified";
        return `${start}-${end} (${strand})`;
      })
      .join(", ");
    return `Primer location${selectedFocusedPrimerAnnotations.length === 1 ? "" : "s"}: ${positions}`;
  }, [selectedFocusedPrimerAnnotations]);
  const selectedFocusedPrimers = useMemo<SeqVizPrimer[]>(() => {
    return selectedFocusedPrimerAnnotations
      .filter((annotation): annotation is (typeof selectedFocusedPrimerAnnotations)[number] & { direction: 1 | -1 } => {
        return annotation.direction === 1 || annotation.direction === -1;
      })
      .map((annotation) => ({
        id: annotation.id,
        name: annotation.name,
        start: annotation.start,
        end: annotation.end,
        direction: annotation.direction,
        color: annotation.color ?? PRIMER_ANNOTATION_COLOR,
      }))
      .sort((left, right) => left.start - right.start || left.direction - right.direction);
  }, [selectedFocusedPrimerAnnotations]);
  const selectedFocusedPrimerSelection = useMemo<SeqVizSelection | undefined>(() => {
    if (!isPrimerSequenceFocusMode || !selectedPlasmidMap || selectedFocusedPrimers.length === 0) return undefined;
    const seqLength = selectedPlasmidMap.seq.length;
    if (seqLength <= 0) return undefined;
    const primer = selectedFocusedPrimers[0];
    const midpoint = Math.max(0, Math.min(seqLength - 1, Math.floor((primer.start + primer.end) / 2)));
    const start = midpoint;
    const end = Math.min(seqLength, midpoint + 1);
    if (end <= start) return undefined;
    return { start, end };
  }, [isPrimerSequenceFocusMode, selectedFocusedPrimers, selectedPlasmidMap]);
  const { selectedLinkedPrimerAnnotations, linkedPrimerAnnotationMetaById } = useMemo(() => {
    const annotations: SeqVizPayload["annotations"] = [];
    const metaById = new Map<string, LinkedPrimerAnnotationMeta>();
    if (!selectedPlasmidMap) {
      return { selectedLinkedPrimerAnnotations: annotations, linkedPrimerAnnotationMetaById: metaById };
    }
    const existingPrimerSignatures = new Set(
      selectedPlasmidMap.annotations
        .filter((annotation) => isPrimerAnnotationType(annotation.type, annotation.name))
        .map((annotation) => {
          const seq = normalizePrimerStatsSequence(annotation.primerSequence) ?? "";
          const direction = annotation.direction === -1 ? -1 : annotation.direction === 1 ? 1 : 0;
          return `${annotation.start}:${annotation.end}:${direction}:${seq}`;
        })
    );

    selectedLinkedPrimerParents.forEach((parent) => {
      const primerMetadata =
        parent.item.metadata && typeof parent.item.metadata === "object"
          ? (parent.item.metadata as Record<string, unknown>)
          : {};
      const primerSequence = normalizePrimerStatsSequence(primerMetadata.primerSequence);
      if (!primerSequence) return;
      const matches = findPrimerBindingSites(selectedPlasmidMap.seq, primerSequence);
      matches.forEach((match, matchIndex) => {
        const signature = `${match.start}:${match.end}:${match.direction}:${primerSequence}`;
        if (existingPrimerSignatures.has(signature)) return;
        existingPrimerSignatures.add(signature);
        const annotationName =
          parent.item.name ||
          (typeof primerMetadata.primerId === "string" && primerMetadata.primerId.trim()
            ? primerMetadata.primerId.trim()
            : `Primer #${parent.item.id}`);
        const id = `linked-primer-${parent.item.id}-${match.start}-${match.end}-${match.direction}-${matchIndex}`;
        const annotation: SeqVizPayload["annotations"][number] = {
          id,
          name: annotationName,
          start: match.start,
          end: match.end,
          direction: match.direction,
          color: PRIMER_ANNOTATION_COLOR,
          type: "primer_bind",
          primerSequence,
        };
        annotations.push(annotation);
        metaById.set(id, {
          sourceItemId: parent.item.id,
          sourceItemName: parent.item.name,
          relation: parent.relation,
          stats: computePrimerStatsFromSequence(primerSequence),
        });
      });
    });
    return {
      selectedLinkedPrimerAnnotations: annotations.sort((left, right) => left.start - right.start || left.end - right.end),
      linkedPrimerAnnotationMetaById: metaById,
    };
  }, [selectedLinkedPrimerParents, selectedPlasmidMap]);
  const selectedPlasmidDisplayAnnotations = useMemo(() => {
    if (!selectedPlasmidMap) return [];
    if (isPrimerSequenceFocusMode) {
      return normalizeMapAnnotations(
        [...selectedPlasmidMap.annotations, ...selectedFocusedPrimerAnnotations],
        selectedPlasmidMap.seq.length
      );
    }
    return normalizeMapAnnotations(
      [...selectedPlasmidMap.annotations, ...selectedLinkedPrimerAnnotations],
      selectedPlasmidMap.seq.length
    );
  }, [isPrimerSequenceFocusMode, selectedFocusedPrimerAnnotations, selectedLinkedPrimerAnnotations, selectedPlasmidMap]);
  const selectedPlasmidLinearPrimers = useMemo<SeqVizPrimer[]>(() => {
    if (!isPrimerSequenceFocusMode) return [];
    return selectedFocusedPrimers;
  }, [isPrimerSequenceFocusMode, selectedFocusedPrimers]);
  const selectedPlasmidMapById = useMemo(() => {
    const index = new Map<string, SeqVizPayload["annotations"][number]>();
    selectedPlasmidDisplayAnnotations.forEach((annotation, annotationIndex) => {
      const id =
        typeof annotation.id === "string" && annotation.id.trim()
          ? annotation.id.trim()
          : buildSeqVizAnnotationId(annotation, annotationIndex);
      index.set(id, { ...annotation, id });
    });
    return index;
  }, [selectedPlasmidDisplayAnnotations]);
  const selectedPlasmidCircularAnnotations = useMemo(() => {
    return selectedPlasmidDisplayAnnotations.map((annotation, annotationIndex) => {
      const id =
        typeof annotation.id === "string" && annotation.id.trim()
          ? annotation.id.trim()
          : buildSeqVizAnnotationId(annotation, annotationIndex);
      const name = String(annotation.name ?? `feature-${annotationIndex + 1}`);
      return {
        ...annotation,
        id,
        name: getCircularAnnotationLabel(name),
      };
    });
  }, [selectedPlasmidDisplayAnnotations]);
  const plasmidMapTooltipLinkedPrimerMeta = useMemo(() => {
    const annotationId = plasmidMapTooltip?.annotation?.id;
    if (!annotationId) return null;
    return linkedPrimerAnnotationMetaById.get(annotationId) ?? null;
  }, [linkedPrimerAnnotationMetaById, plasmidMapTooltip?.annotation?.id]);
  const selectedLinearPrimerTooltipAnnotation = useMemo(() => {
    if (!selectedLinearPrimerTooltipId) return null;
    return selectedPlasmidMapById.get(selectedLinearPrimerTooltipId) ?? null;
  }, [selectedLinearPrimerTooltipId, selectedPlasmidMapById]);
  const selectedLinearPrimerTooltipLinkedMeta = useMemo(() => {
    if (!selectedLinearPrimerTooltipId) return null;
    return linkedPrimerAnnotationMetaById.get(selectedLinearPrimerTooltipId) ?? null;
  }, [linkedPrimerAnnotationMetaById, selectedLinearPrimerTooltipId]);
  const selectedLinearPrimerTooltipStats = useMemo(() => {
    if (!selectedLinearPrimerTooltipAnnotation) return null;
    return (
      selectedLinearPrimerTooltipLinkedMeta?.stats ??
      computePrimerStatsFromSequence(selectedLinearPrimerTooltipAnnotation.primerSequence)
    );
  }, [selectedLinearPrimerTooltipAnnotation, selectedLinearPrimerTooltipLinkedMeta]);
  const selectedParentLinks = useMemo(
    () =>
      parentLinks
        .map((link) => ({
          ...link,
          parentItem:
            hierarchyItemById.get(link.parentRegistryId) ??
            viewerItems.find((item) => item.id === link.parentRegistryId) ??
            null
        }))
        .sort((left, right) => {
          if (!left.parentItem || !right.parentItem) return left.parentRegistryId - right.parentRegistryId;
          return left.parentItem.kind === right.parentItem.kind
            ? left.parentItem.name.localeCompare(right.parentItem.name)
            : left.parentItem.kind.localeCompare(right.parentItem.kind);
        }),
    [hierarchyItemById, parentLinks, viewerItems]
  );
  const selectedChildLinks = useMemo(
    () =>
      childLinks
        .map((link) => ({
          ...link,
          childItem:
            hierarchyItemById.get(link.childRegistryId) ??
            viewerItems.find((item) => item.id === link.childRegistryId) ??
            null
        }))
        .sort((left, right) => {
          if (!left.childItem || !right.childItem) return left.childRegistryId - right.childRegistryId;
          return left.childItem.kind === right.childItem.kind
            ? left.childItem.name.localeCompare(right.childItem.name)
            : left.childItem.kind.localeCompare(right.childItem.kind);
        }),
    [childLinks, hierarchyItemById, viewerItems]
  );
  const selectedMetadataInteractions = useMemo(
    () =>
      Array.isArray(selectedHierarchyItem?.metadata?.interactions)
        ? selectedHierarchyItem.metadata.interactions
            .map((interaction) => {
              const label =
                typeof interaction?.label === "string" && interaction.label.trim()
                  ? interaction.label.trim()
                  : null;
              const position =
                typeof interaction?.position === "number" && Number.isFinite(interaction.position)
                  ? interaction.position
                  : null;
              const description =
                typeof interaction?.description === "string" && interaction.description.trim()
                  ? interaction.description.trim()
                  : null;
              if (!label && position == null && !description) return null;
              return { label, position, description };
            })
            .filter(
              (interaction): interaction is { label: string | null; position: number | null; description: string | null } =>
                interaction != null
            )
        : [],
    [selectedHierarchyItem]
  );
  const selectedMetadataSummary = useMemo(() => {
    if (!selectedHierarchyItem) return [];
    const metadata = selectedHierarchyItem.metadata;
    const metadataSource = metadata && typeof metadata === "object" ? (metadata as Record<string, unknown>) : null;
    if (!metadataSource) return [];
    const candidateFields = getRegistryFields(selectedHierarchyItem).filter(
      (field) => !registrySummarySkippedFields.has(field.id)
    );
    const knownEntries = candidateFields
      .map((field) => {
        if (!hasRegistrySummaryValue(metadata, field.id)) return null;
        const rawValue = getRegistryFieldValue(selectedHierarchyItem, field.id, viewerItems);
        if (!rawValue.trim()) return null;
        const value = formatRegistryValueWithUnit(field.id, rawValue);
        return {
          id: field.id,
          label: field.label,
          value
        };
      })
      .filter((item): item is { id: string; label: string; value: string } => item != null);
    const knownFieldIds = new Set(candidateFields.map((field) => field.id));
    const extraEntries = Object.entries(metadataSource)
      .map(([key, value]) => {
        if (registrySummarySkippedFields.has(key) || knownFieldIds.has(key)) return null;
        const formattedValue = formatRegistrySummaryValue(value, key, viewerItems);
        if (!formattedValue) return null;
        return {
          id: key,
          label: formatRegistrySummaryKeyLabel(key),
          value: formattedValue
        };
      })
      .filter((item): item is { id: string; label: string; value: string } => item != null);
    return [...knownEntries, ...extraEntries];
  }, [selectedHierarchyItem, viewerItems]);
  const targetProteins = useMemo(() => encodedProteins.filter((protein) => protein.isTarget), [encodedProteins]);
  const proteinsToShow = targetProteins.length ? targetProteins : encodedProteins;
  const entryLinkCountByRegistryId = useMemo(() => {
    const map = new Map<number, number>();
    [...hierarchySourceItems, ...viewerItems].forEach((item) => {
      if (Array.isArray(item.entryLinks)) {
        map.set(item.id, item.entryLinks.length);
        return;
      }
      if (!map.has(item.id)) {
        map.set(item.id, 0);
      }
    });
    return map;
  }, [hierarchySourceItems, viewerItems]);

  const usesLinks = entryLinks.filter((link) => link.linkType === "uses");
  const producesLinks = entryLinks.filter((link) => link.linkType === "produces");
  const selectedUsesLinks = selectedRegistryLinks.filter((link) => link.linkType === "uses");
  const selectedProducesLinks = selectedRegistryLinks.filter((link) => link.linkType === "produces");
  const selectedHierarchyNotebookLinkCount = selectedHierarchyItem
    ? entryLinkCountByRegistryId.get(selectedHierarchyItem.id) ?? 0
    : 0;
  const popupUsesLinks = linkedNotebookPopupLinks.filter((link) => link.linkType === "uses");
  const popupProducesLinks = linkedNotebookPopupLinks.filter((link) => link.linkType === "produces");
  const formatLinkDetails = (details: Record<string, unknown>) => {
    const entries = Object.entries(details ?? {});
    if (entries.length === 0) return "";
    return entries.map(([key, value]) => `${key}=${String(value)}`).join(", ");
  };

  const loadEntryLinks = (id: number) => {
    fetchRegistryItem(id, true)
      .then((item) => setEntryLinks(item.entryLinks ?? []))
      .catch(() => setEntryLinks([]));
  };

  const closeLinkedNotebookPopup = () => {
    setLinkedNotebookPopupItem(null);
    setLinkedNotebookPopupLinks([]);
    setLinkedNotebookPopupLoading(false);
  };

  const openLinkedNotebookEntry = (entryId: number, closePopup = false) => {
    if (closePopup) {
      closeLinkedNotebookPopup();
    }
    if (!onOpenNotebookEntry) return;
    void onOpenNotebookEntry(entryId);
  };

  const openLinkedNotebookPopup = (item: RegistryItem) => {
    setLinkedNotebookPopupItem(item);
    if (Array.isArray(item.entryLinks)) {
      setLinkedNotebookPopupLinks(item.entryLinks);
      setLinkedNotebookPopupLoading(false);
      return;
    }
    setLinkedNotebookPopupLoading(true);
    fetchRegistryItem(item.id, true)
      .then((fullItem) => {
        setLinkedNotebookPopupLinks(fullItem.entryLinks ?? []);
      })
      .catch(() => {
        setLinkedNotebookPopupLinks([]);
      })
      .finally(() => {
        setLinkedNotebookPopupLoading(false);
      });
  };

  useEffect(() => {
    if (!editingId) {
      setEntryLinks([]);
      return;
    }
    loadEntryLinks(editingId);
  }, [editingId]);

  useEffect(() => {
    if (selectedRegistryId == null) {
      setSelectedRegistryLinks([]);
      setSelectedRegistryLinksLoading(false);
      return;
    }
    let cancelled = false;
    setSelectedRegistryLinksLoading(true);
    fetchRegistryItem(selectedRegistryId, true)
      .then((item) => {
        if (cancelled) return;
        setSelectedRegistryLinks(item.entryLinks ?? []);
      })
      .catch(() => {
        if (cancelled) return;
        setSelectedRegistryLinks([]);
      })
      .finally(() => {
        if (cancelled) return;
        setSelectedRegistryLinksLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedRegistryId]);

  useEffect(() => {
    if (!plasmidMapTargetItem) {
      setSelectedRegistryAttachments([]);
      setSelectedRegistryAttachmentsLoading(false);
      setSelectedPlasmidMap(null);
      setSelectedPlasmidMapLoading(false);
      setSelectedPlasmidMapError(null);
      return;
    }

    let cancelled = false;
    setSelectedRegistryAttachmentsLoading(true);
    setSelectedPlasmidMapError(null);

    fetchRegistryAttachments(plasmidMapTargetItem.id)
      .then(async (files) => {
        if (cancelled) return;
        setSelectedRegistryAttachments(files);
        setSelectedRegistryAttachmentsLoading(false);

        const mapCandidates = getPlasmidMapAttachmentCandidates(files);
        if (mapCandidates.length === 0) {
          setSelectedPlasmidMap(null);
          setSelectedPlasmidMapLoading(false);
          return;
        }

        setSelectedPlasmidMapLoading(true);
        let lastErrorMessage: string | null = null;
        let bestMap: PlasmidMapData | null = null;
        let bestScore: PlasmidMapCandidateScore | null = null;
        for (let candidateIndex = 0; candidateIndex < mapCandidates.length; candidateIndex += 1) {
          const candidate = mapCandidates[candidateIndex];
          try {
            let hydrated = plasmidMapCacheRef.current.get(candidate.id);
            if (hydrated && /\.dna$/i.test(candidate.fileName)) {
              const { primerCount, withSequenceCount } = countPrimerSequences(hydrated.annotations);
              if (primerCount > 0 && withSequenceCount === 0) {
                // Refetch stale DNA maps that were cached before primer sequence enrichment was available.
                plasmidMapCacheRef.current.delete(candidate.id);
                hydrated = undefined;
              }
            }
            if (!hydrated) {
              let payload: SeqVizPayload;
              try {
                payload = await fetchRegistryAttachmentSeqviz(plasmidMapTargetItem.id, candidate.id);
              } catch (endpointError) {
                // Fallback to client-side parsing when server-side parsing is unavailable.
                if (!shouldFallbackToClientSeqVizParser(endpointError)) throw endpointError;
                payload = await parseAttachmentToSeqVizPayload(plasmidMapTargetItem.id, candidate);
              }
              if (cancelled) return;
              const normalizedPayload: SeqVizPayload = {
                ...payload,
                annotations: normalizeMapAnnotations(payload.annotations ?? [], payload.seq.length),
              };
              hydrated = {
                ...normalizedPayload,
                attachmentId: candidate.id,
                attachmentName: candidate.fileName,
              };
              plasmidMapCacheRef.current.set(candidate.id, hydrated);
            }
            if (cancelled) return;
            const candidateScore = getPlasmidMapCandidateScore(hydrated, candidateIndex);
            if (isBetterPlasmidMapCandidateScore(candidateScore, bestScore)) {
              bestMap = hydrated;
              bestScore = candidateScore;
            }
          } catch (mapError) {
            lastErrorMessage =
              mapError instanceof Error ? mapError.message : "Unable to parse plasmid map attachment.";
          }
        }
        if (bestMap) {
          setSelectedPlasmidMap(bestMap);
          setSelectedPlasmidMapError(null);
          setSelectedPlasmidMapLoading(false);
          return;
        }
        if (cancelled) return;
        setSelectedPlasmidMap(null);
        setSelectedPlasmidMapLoading(false);
        const normalizedError =
          lastErrorMessage && /\b404\b/.test(lastErrorMessage)
            ? `No readable sequence attachment was found for this plasmid. Upload a fresh ${SEQUENCE_MAP_FILE_LABEL} file.`
            : lastErrorMessage ?? "Unable to parse plasmid map.";
        setSelectedPlasmidMapError(normalizedError);
      })
      .catch(() => {
        if (cancelled) return;
        setSelectedRegistryAttachments([]);
        setSelectedRegistryAttachmentsLoading(false);
        setSelectedPlasmidMap(null);
        setSelectedPlasmidMapLoading(false);
        setSelectedPlasmidMapError("Unable to load attachments.");
      });

    return () => {
      cancelled = true;
    };
  }, [plasmidMapTargetItem]);

  useEffect(() => {
    setPlasmidMapTooltip(null);
  }, [plasmidMapTargetItem?.id, selectedPlasmidMap?.attachmentId, selectedRegistryId]);

  useEffect(() => {
    if (!isPrimerSequenceFocusMode || !selectedFocusedPrimerSelection) {
      setSelectedPrimerFocusSelection(undefined);
      return;
    }
    setSelectedPrimerFocusSelection(undefined);
    const frameId = window.requestAnimationFrame(() => {
      setSelectedPrimerFocusSelection(selectedFocusedPrimerSelection);
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [
    isPrimerSequenceFocusMode,
    plasmidMapTargetItem?.id,
    selectedFocusedPrimerSelection?.end,
    selectedFocusedPrimerSelection?.start,
    selectedHierarchyItem?.id,
  ]);

  useEffect(() => {
    setSelectedLinearPrimerTooltipId(null);
  }, [isPrimerSequenceFocusMode, plasmidMapTargetItem?.id, selectedPlasmidMap?.attachmentId, selectedRegistryId]);

  useEffect(() => {
    const updateSplitRatioFromPointer = (clientX: number) => {
      const rect = splitContainerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const availableWidth = rect.width - REGISTRY_SPLIT_HANDLE_WIDTH_PX;
      if (availableWidth <= 0) return;
      const maxLeftPx = availableWidth - REGISTRY_SPLIT_MIN_HIERARCHY_WIDTH_PX;
      if (maxLeftPx <= REGISTRY_SPLIT_MIN_TABLE_WIDTH_PX) return;
      const nextLeftPx = Math.min(
        maxLeftPx,
        Math.max(REGISTRY_SPLIT_MIN_TABLE_WIDTH_PX, clientX - rect.left - REGISTRY_SPLIT_HANDLE_WIDTH_PX / 2)
      );
      setSplitRatio(nextLeftPx / availableWidth);
    };

    const clearResizeStyles = () => {
      document.body.style.removeProperty("cursor");
      document.body.style.removeProperty("user-select");
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (!splitResizeStateRef.current) return;
      updateSplitRatioFromPointer(event.clientX);
    };

    const handlePointerUp = (event: PointerEvent) => {
      if (splitResizeStateRef.current && event.pointerId !== splitResizeStateRef.current.pointerId) return;
      if (!splitResizeStateRef.current) return;
      splitResizeStateRef.current = null;
      setIsSplitResizing(false);
      clearResizeStyles();
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
      clearResizeStyles();
    };
  }, []);

  useEffect(() => {
    if (viewerMode === "split") return;
    splitResizeStateRef.current = null;
    setIsSplitResizing(false);
    document.body.style.removeProperty("cursor");
    document.body.style.removeProperty("user-select");
  }, [viewerMode]);

  useEffect(() => {
    if (viewerMode === "table") return;
    setColumnEditorOpen(false);
  }, [viewerMode]);

  useEffect(() => {
    if (!columnEditorOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (columnEditorPopupRef.current?.contains(event.target)) return;
      if (columnEditorButtonRef.current?.contains(event.target)) return;
      setColumnEditorOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setColumnEditorOpen(false);
    };
    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [columnEditorOpen]);

  useEffect(() => {
    if (selectedRegistryId == null) return;
    const existsInHierarchy = hierarchySourceItems.some((item) => item.id === selectedRegistryId);
    const existsInTable = viewerItems.some((item) => item.id === selectedRegistryId);
    if (!existsInHierarchy && !existsInTable) {
      setSelectedRegistryId(null);
    }
  }, [hierarchySourceItems, selectedRegistryId, viewerItems]);

  useEffect(() => {
    if (!createOpen && viewerMode === "table") return;
    let cancelled = false;
    const loadHierarchyItems = async () => {
      setTreeLoading(true);
      setTreeLoadError(null);
      try {
        const pageLimit = 200;
        let offset = 0;
        let expectedTotal = Number.POSITIVE_INFINITY;
        const collected: RegistryItem[] = [];
        const treeQuery = createOpen ? "" : query;
        while (offset < expectedTotal) {
          const attachmentsFilter = createOpen ? false : showAttachmentsOnly;
          const response = await fetchRegistry({
            q: treeQuery || undefined,
            kind: "",
            limit: pageLimit,
            offset,
            hasAttachments: attachmentsFilter,
            includeEntryLinks: true
          });
          expectedTotal = response.total;
          if (response.items.length === 0) break;
          collected.push(...response.items);
          offset += response.items.length;
        }
        if (cancelled) return;
        setTreeItems(collected);
      } catch (loadError) {
        if (!cancelled) {
          const message = loadError instanceof Error ? loadError.message : "Unable to load hierarchy.";
          setTreeLoadError(message);
        }
      } finally {
        if (!cancelled) {
          setTreeLoading(false);
        }
      }
    };
    void loadHierarchyItems();
    return () => {
      cancelled = true;
    };
  }, [createOpen, query, showAttachmentsOnly, viewerMode]);

  const treeGraph = useMemo(() => {
    const byId = new Map<number, RegistryItem>();
    treeItems.forEach((item) => byId.set(item.id, item));
    const edgeIndex = new Map<number, Map<number, Set<string>>>();
    const parentCounts = new Map<number, number>();

    const addEdge = (parentId: number | null, childId: number, label: string) => {
      if (!parentId || parentId === childId) return;
      if (!byId.has(parentId) || !byId.has(childId)) return;
      let childMap = edgeIndex.get(parentId);
      if (!childMap) {
        childMap = new Map<number, Set<string>>();
        edgeIndex.set(parentId, childMap);
      }
      let labels = childMap.get(childId);
      if (!labels) {
        labels = new Set<string>();
        childMap.set(childId, labels);
      }
      labels.add(label);
      parentCounts.set(childId, (parentCounts.get(childId) ?? 0) + 1);
    };

    byId.forEach((item) => {
      const meta = (item.metadata ?? null) as Record<string, unknown> | null;
      const parentLinks = parseParentLinks(meta);
      parentLinks.forEach((link) => {
        addEdge(link.parentRegistryId, item.id, link.relation?.trim() || "parent");
      });
    });

    const childrenByParent = new Map<number, TreeChildEdge[]>();
    let edgeCount = 0;
    edgeIndex.forEach((childMap, parentId) => {
      const edges = Array.from(childMap.entries())
        .map(([childId, labels]) => ({ childId, labels: Array.from(labels).sort() }))
        .sort((a, b) => {
          const left = byId.get(a.childId);
          const right = byId.get(b.childId);
          if (!left || !right) return a.childId - b.childId;
          return left.kind === right.kind ? left.name.localeCompare(right.name) : left.kind.localeCompare(right.kind);
        });
      edgeCount += edges.length;
      childrenByParent.set(parentId, edges);
    });

    const roots = Array.from(byId.keys())
      .filter((id) => !parentCounts.has(id))
      .sort((a, b) => {
        const left = byId.get(a);
        const right = byId.get(b);
        if (!left || !right) return a - b;
        return left.kind === right.kind ? left.name.localeCompare(right.name) : left.kind.localeCompare(right.kind);
      });

    const rootGroups = new Map<string, number[]>();
    roots.forEach((id) => {
      const item = byId.get(id);
      const kindKey = item?.kind ?? "Other";
      const existing = rootGroups.get(kindKey) ?? [];
      existing.push(id);
      rootGroups.set(kindKey, existing);
    });

    return {
      byId,
      roots,
      rootGroups: Array.from(rootGroups.entries()).sort((a, b) => a[0].localeCompare(b[0])),
      childrenByParent,
      edgeCount
    };
  }, [treeItems]);

  const flowLayouts = useMemo(() => {
    const layouts: {
      name: string;
      nodes: FlowNode[];
      edges: FlowEdge[];
      width: number;
      height: number;
    }[] = [];
    if (treeGraph.byId.size === 0) return layouts;

    const cardWidth = 210;
    const cardHeight = 54;
    const colStep = 260;
    const rowStep = 110;
    const padding = 20;

    const buildLayout = (name: string, rootIds: number[]) => {
      const nodeMap = new Map<number, FlowNode>();
      const edges: FlowEdge[] = [];
      let maxDepth = 0;
      let nextColumn = 0;
      const visiting = new Set<number>();
      const visited = new Set<number>();

      const placeNode = (nodeId: number, depth: number): number => {
        if (visiting.has(nodeId)) {
          const x = nextColumn;
          nextColumn += 1;
          const item = treeGraph.byId.get(nodeId);
          if (item) {
            nodeMap.set(nodeId, {
              id: nodeId,
              x: padding + x * colStep,
              y: padding + depth * rowStep,
              depth,
              item
            });
            maxDepth = Math.max(maxDepth, depth);
          }
          return x;
        }
        if (visited.has(nodeId)) {
          const existing = nodeMap.get(nodeId);
          if (existing) return (existing.x - padding) / colStep;
        }
        visiting.add(nodeId);
        const children = treeGraph.childrenByParent.get(nodeId) ?? [];
        let x: number;
        if (children.length === 0) {
          x = nextColumn;
          nextColumn += 1;
        } else {
          const childXs = children.map((child) => placeNode(child.childId, depth + 1));
          x = (Math.min(...childXs) + Math.max(...childXs)) / 2;
        }
        const item = treeGraph.byId.get(nodeId);
        if (item) {
          nodeMap.set(nodeId, {
            id: nodeId,
            x: padding + x * colStep,
            y: padding + depth * rowStep,
            depth,
            item
          });
          maxDepth = Math.max(maxDepth, depth);
        }
        visiting.delete(nodeId);
        visited.add(nodeId);
        return x;
      };

      rootIds.forEach((rootId) => placeNode(rootId, 0));

      const nodes = Array.from(nodeMap.values());
      nodes.forEach((node) => {
        const children = treeGraph.childrenByParent.get(node.id) ?? [];
        children.forEach((child) => {
          const childNode = nodeMap.get(child.childId);
          if (!childNode) return;
          const label = child.labels.join(" / ");
          edges.push({
            fromId: node.id,
            toId: child.childId,
            label,
            fromX: node.x + cardWidth / 2,
            fromY: node.y + cardHeight,
            toX: childNode.x + cardWidth / 2,
            toY: childNode.y
          });
        });
      });

      const width = Math.max(1, nextColumn) * colStep + cardWidth + padding;
      const height = (maxDepth + 1) * rowStep + cardHeight + padding;
      layouts.push({ name, nodes, edges, width, height });
    };

    if (treeGraph.rootGroups.length > 0) {
      treeGraph.rootGroups.forEach(([groupName, rootIds]) => buildLayout(groupName, rootIds));
    } else {
      buildLayout("Unresolved", Array.from(treeGraph.byId.keys()));
    }
    return layouts;
  }, [treeGraph]);

  const visibleFlowLayouts = useMemo(() => {
    const cardWidth = 210;
    const cardHeight = 54;
    const padding = 20;

    const rebaseLayout = (layout: (typeof flowLayouts)[number], nodes: FlowNode[], edges: FlowEdge[]) => {
      const minX = Math.min(...nodes.map((node) => node.x));
      const minY = Math.min(...nodes.map((node) => node.y));
      const shiftX = Math.max(0, minX - padding);
      const shiftY = Math.max(0, minY - padding);
      const shiftedNodes = nodes.map((node) => ({
        ...node,
        x: node.x - shiftX,
        y: node.y - shiftY
      }));
      const shiftedEdges = edges.map((edge) => ({
        ...edge,
        fromX: edge.fromX - shiftX,
        fromY: edge.fromY - shiftY,
        toX: edge.toX - shiftX,
        toY: edge.toY - shiftY
      }));
      const maxNodeX = Math.max(...shiftedNodes.map((node) => node.x));
      const maxNodeY = Math.max(...shiftedNodes.map((node) => node.y));
      const contentWidth = Math.max(320, Math.ceil(maxNodeX + cardWidth + padding));
      const contentHeight = Math.max(180, Math.ceil(maxNodeY + cardHeight + padding));
      const width = viewerMode === "split" ? contentWidth : Math.max(layout.width, contentWidth);
      const height = viewerMode === "split" ? contentHeight : Math.max(layout.height, contentHeight);
      return { ...layout, nodes: shiftedNodes, edges: shiftedEdges, width, height };
    };

    if (viewerMode !== "split" || !selectedHierarchyIds) {
      return flowLayouts.map((layout) => rebaseLayout(layout, layout.nodes, layout.edges));
    }
    return flowLayouts
      .map((layout) => {
        const nodes = layout.nodes.filter((node) => selectedHierarchyIds.has(node.id));
        if (nodes.length === 0) return null;
        const edges = layout.edges.filter(
          (edge) => selectedHierarchyIds.has(edge.fromId) && selectedHierarchyIds.has(edge.toId)
        );
        return rebaseLayout(layout, nodes, edges);
      })
      .filter((layout): layout is (typeof flowLayouts)[number] => layout != null);
  }, [flowLayouts, selectedHierarchyIds, viewerMode]);

  const handleSubmit = async () => {
    setError(null);
    setSuccess(null);
    const isEditing = Boolean(editingId);
    const effectiveName = kind === "Papers" && paperTitle.trim() ? paperTitle.trim() : name.trim();
    if (!effectiveName) {
      setError("Asset name is required.");
      return;
    }
    if (kind === "Plasmid") {
      if (plasmidId.trim() && !/^p[A-Z]{2,4}\d{4}$/.test(plasmidId.trim())) {
        setError("Plasmid ID must be p + initials + 4 digits (e.g. pLF0001).");
        return;
      }
      if (concentration.trim()) {
        const concentrationValue = Number(concentration);
        if (!Number.isFinite(concentrationValue) || concentrationValue <= 0) {
          setError("Concentration must be a positive number.");
          return;
        }
      }
    }
    if (kind === "Protein") {
      if (proteinChains.length === 0) {
        setError("Add at least one protein chain.");
        return;
      }
      const missingName = proteinChains.find((chain) => !chain.name.trim());
      if (missingName) {
        setError("Each protein chain must have a name.");
        return;
      }
      const missingSequence = proteinChains.find((chain) => !chain.sequence.trim());
      if (missingSequence) {
        setError("Each protein chain must have an amino acid sequence.");
        return;
      }
    }
    if (kind === "Protein preparation") {
      if (concentrationMgMl.trim()) {
        const value = Number(concentrationMgMl);
        if (!Number.isFinite(value) || value <= 0) {
          setError("Concentration (mg/mL) must be a positive number.");
          return;
        }
      }
      if (concentrationUm.trim()) {
        const value = Number(concentrationUm);
        if (!Number.isFinite(value) || value <= 0) {
          setError("Concentration (uM) must be a positive number.");
          return;
        }
      }
      if (a260a280.trim()) {
        const value = Number(a260a280);
        if (!Number.isFinite(value) || value < 0) {
          setError("A260/A280 must be a non-negative number.");
          return;
        }
      }
      if (molecularWeightDa.trim()) {
        const value = Number(molecularWeightDa);
        if (!Number.isFinite(value) || value <= 0) {
          setError("Molecular weight (Da) must be a positive number.");
          return;
        }
      }
      if (molarExtinctionCoeff.trim()) {
        const value = Number(molarExtinctionCoeff);
        if (!Number.isFinite(value) || value <= 0) {
          setError("Molar extinction coefficient must be a positive number.");
          return;
        }
      }
      if (aliquotSizeUl.trim()) {
        const value = Number(aliquotSizeUl);
        if (!Number.isFinite(value) || value <= 0) {
          setError("Aliquot size (uL) must be a positive number.");
          return;
        }
      }
      if (aliquotCount.trim()) {
        const value = Number(aliquotCount);
        if (!Number.isFinite(value) || value <= 0 || !Number.isInteger(value)) {
          setError("Aliquot count must be a positive whole number.");
          return;
        }
      }
      const invalidComplexMember = complexMembers.find((member) => {
        if (!member.stoichiometry.trim()) return false;
        const value = Number(member.stoichiometry);
        return !Number.isFinite(value) || value <= 0;
      });
      if (invalidComplexMember) {
        setError("Complex member stoichiometry must be a positive number.");
        return;
      }
    }
    if (kind === "Expression") {
      if (virusVolume.trim()) {
        const value = Number(virusVolume);
        if (!Number.isFinite(value) || value < 0) {
          setError("Volume of virus must be a non-negative number.");
          return;
        }
      }
      if (volumePerFlaskL.trim()) {
        const value = Number(volumePerFlaskL);
        if (!Number.isFinite(value) || value < 0) {
          setError("Volume per flask must be a non-negative number.");
          return;
        }
      }
      if (totalVolumeL.trim()) {
        const value = Number(totalVolumeL);
        if (!Number.isFinite(value) || value < 0) {
          setError("Total volume must be a non-negative number.");
          return;
        }
      }
      if (iptgMm.trim()) {
        const value = Number(iptgMm);
        if (!Number.isFinite(value) || value < 0) {
          setError("[IPTG] induction must be a non-negative number.");
          return;
        }
      }
      if (odInduction.trim()) {
        const value = Number(odInduction);
        if (!Number.isFinite(value) || value < 0) {
          setError("OD induction must be a non-negative number.");
          return;
        }
      }
      if (temperature.trim()) {
        const value = Number(temperature);
        if (!Number.isFinite(value) || value < 0) {
          setError("Temperature must be a non-negative number.");
          return;
        }
      }
    }
    if (kind === "Primers") {
      if (primerId.trim() && !/^LF\d{4}$/.test(primerId.trim())) {
        setError("Oligo ID must be LF followed by 4 digits (e.g. LF0001).");
        return;
      }
      const numericChecks = [
        { value: primerLength, label: "Length" },
        { value: primerMw, label: "MW" },
        { value: primerGcContent, label: "GC content" },
        { value: primerTm, label: "Melting T" },
        { value: primerScaleUmol, label: "Scale (µmol)" },
        { value: primerYieldUg, label: "Yield (µg)" },
        { value: primerYieldNmol, label: "Yield (nmol)" },
        { value: primerConcentrationUm, label: "Concentration (µM)" },
        { value: primerConcentrationNgUl, label: "Concentration (ng/µL)" }
      ];
      for (const item of numericChecks) {
        if (!item.value.trim()) continue;
        const parsed = Number(item.value);
        if (!Number.isFinite(parsed) || parsed < 0) {
          setError(`${item.label} must be a non-negative number.`);
          return;
        }
      }
    }
    if (kind === "Cryo-EM Grid") {
      const numericChecks = [
        { value: appliedVolumeUl, label: "Applied volume (uL)" },
        { value: blotTimeS, label: "Blot time (s)" },
        { value: humidityPercent, label: "Humidity (%)" },
        { value: temperatureC, label: "Temperature (C)" },
        { value: magnification, label: "Magnification" },
        { value: pixelSizeA, label: "Pixel size (A)" },
        { value: doseEPerA2, label: "Dose (e-/A^2)" },
        { value: moviesCollected, label: "Movies collected" }
      ];
      for (const item of numericChecks) {
        if (!item.value.trim()) continue;
        const parsed = Number(item.value);
        if (!Number.isFinite(parsed) || parsed < 0) {
          setError(`${item.label} must be a non-negative number.`);
          return;
        }
      }
    }
    const textValue = (value: string) => {
      const trimmed = value.trim();
      if (!editingId) return trimmed || undefined;
      return trimmed;
    };
    const kindById = new Map(hierarchySourceItems.map((item) => [item.id, item.kind]));
    const normalizedParentLinks = parentLinks
      .filter((link) => Number.isInteger(link.parentRegistryId) && link.parentRegistryId > 0)
      .map((link) => {
        const relation =
          link.relation?.trim() ||
          inferDefaultParentRelation(kindById.get(link.parentRegistryId), kind) ||
          undefined;
        return { parentRegistryId: link.parentRegistryId, relation };
      })
      .filter(
        (link, index, source) =>
          source.findIndex((candidate) => candidate.parentRegistryId === link.parentRegistryId) === index
      );
    const normalizedChildLinks = childLinks
      .filter((link) => Number.isInteger(link.childRegistryId) && link.childRegistryId > 0)
      .map((link) => ({ childRegistryId: link.childRegistryId, relation: link.relation?.trim() || undefined }))
      .filter(
        (link, index, source) =>
          source.findIndex((candidate) => candidate.childRegistryId === link.childRegistryId) === index
      );
    for (const link of normalizedParentLinks) {
      if (editingId != null && link.parentRegistryId === editingId) {
        setError("A registry item cannot be its own parent.");
        return;
      }
      if (
        editingId != null &&
        wouldCreateHierarchyCycle(hierarchyParentsByChild, link.parentRegistryId, editingId)
      ) {
        setError("This parent would create a cycle in the hierarchy.");
        return;
      }
      const childStage = getHierarchyStage(kind);
      if (childStage != null) {
        const parentKind = kindById.get(link.parentRegistryId);
        const parentStage = getHierarchyStage(parentKind ?? null);
        if (parentStage == null || parentStage >= childStage) {
          setError(`Parent #${link.parentRegistryId} is not valid for ${kind}.`);
          return;
        }
      }
    }
    for (const link of normalizedChildLinks) {
      if (editingId != null && link.childRegistryId === editingId) {
        setError("A registry item cannot be its own child.");
        return;
      }
      if (
        editingId != null &&
        wouldCreateHierarchyCycle(hierarchyParentsByChild, editingId, link.childRegistryId)
      ) {
        setError("This child would create a cycle in the hierarchy.");
        return;
      }
      const parentStage = getHierarchyStage(kind);
      if (parentStage != null) {
        const childKind = kindById.get(link.childRegistryId);
        const childStage = getHierarchyStage(childKind ?? null);
        if (childStage == null || childStage <= parentStage) {
          setError(`Child #${link.childRegistryId} is not valid for ${kind}.`);
          return;
        }
      }
    }
    const applyHierarchyMetadata = (base: Record<string, unknown> | null) => {
      const next: Record<string, unknown> = { ...(base ?? {}) };
      if (editingId || normalizedParentLinks.length > 0) {
        next.parentRegistryIds = normalizedParentLinks.map((link) => link.parentRegistryId);
        next.parentLinks = normalizedParentLinks.map((link) => ({
          parentRegistryId: link.parentRegistryId,
          ...(link.relation ? { relation: link.relation } : {})
        }));
      } else {
        delete (next as { parentRegistryIds?: unknown }).parentRegistryIds;
        delete (next as { parentLinks?: unknown }).parentLinks;
      }
      delete (next as { parentRegistryId?: unknown }).parentRegistryId;
      const uniqueRelations = Array.from(
        new Set(normalizedParentLinks.map((link) => link.relation).filter((relation): relation is string => Boolean(relation)))
      );
      if (uniqueRelations.length === 1) {
        next.parentRelation = uniqueRelations[0];
      } else if (editingId || normalizedParentLinks.length === 0) {
        delete (next as { parentRelation?: unknown }).parentRelation;
      }
      return Object.keys(next).length > 0 ? next : null;
    };
    const domainCache = new Map<string, DomainRow[]>();
    const getUniProtDomains = async (id: string) => {
      const key = id.trim().toUpperCase();
      if (!key) return [];
      if (domainCache.has(key)) return domainCache.get(key) ?? [];
      const domains = await fetchUniProtDomains(key);
      domainCache.set(key, domains);
      return domains;
    };

    let encodedProteinsPayload: EncodedProteinMetadata[] = encodedProteins.map((protein) => ({
      ...protein,
      domains: buildDomainMetadataFromRows(protein.domains ?? [], isEditing)
    }));
    if (kind === "Plasmid" && encodedProteins.length > 0) {
      encodedProteinsPayload = await Promise.all(
        encodedProteins.map(async (protein) => {
          let nextRows = protein.domains ?? [];
          const proteinDomains = buildDomainMetadataFromRows(nextRows, isEditing);
          if ((!proteinDomains || proteinDomains.length === 0) && protein.uniprotId) {
            const fetched = await getUniProtDomains(protein.uniprotId);
            if (fetched.length > 0) {
              nextRows = fetched;
            }
          }
          return {
            ...protein,
            domains: buildDomainMetadataFromRows(nextRows, isEditing)
          };
        })
      );
    }
    const complexMembersPayload =
      kind === "Protein preparation" ? buildComplexMembersMetadata(isEditing) : undefined;
    const primaryComplexUniProt =
      Array.isArray(complexMembersPayload) && complexMembersPayload.length > 0
        ? complexMembersPayload.find((member) => member.uniprotId)?.uniprotId
        : undefined;
    const primaryInputUniProt = uniprotId.trim().toUpperCase();
    const normalizedPrimaryUniProt = primaryInputUniProt || primaryComplexUniProt || (isEditing ? "" : undefined);

    const metadata =
      kind === "Protein"
        ? applyHierarchyMetadata({
            proteinChains: proteinChains
              .map((chain) => ({
                name: chain.name.trim(),
                sequence: chain.sequence.trim()
              }))
              .filter((chain) => chain.name && chain.sequence),
            sequence: textValue(
              proteinChains
                .map((chain) => chain.sequence.replace(/\s+/g, ""))
                .join("") || proteinSequence.replace(/\s+/g, "")
            )
          })
        : kind === "Plasmid"
        ? applyHierarchyMetadata(
            {
              plasmidId: textValue(plasmidId),
              insert: textValue(plasmidInsert),
              backbone: textValue(backbone),
              resistance: resistance.length ? resistance.join(", ") : editingId ? "" : undefined,
              status: textValue(status),
              location: textValue(location),
              primers: textValue(primers),
              concentrationNgUl: concentration.trim() ? Number(concentration) : undefined,
              sequenced,
              sequenceAA: textValue(sequenceAA),
              sequence: textValue(plasmidDnaSequence),
              uniprotId: textValue(uniprotId),
            comments: textValue(comments),
            encodedProteins: encodedProteinsPayload
          }
        )
        : kind === "Protein preparation"
          ? applyHierarchyMetadata(
              {
              aliquotLabel: textValue(aliquotLabel),
              concentrationMgMl: concentrationMgMl.trim() ? Number(concentrationMgMl) : undefined,
              concentrationUm: concentrationUm.trim() ? Number(concentrationUm) : undefined,
              a260a280: a260a280.trim() ? Number(a260a280) : undefined,
              molecularWeightDa: molecularWeightDa.trim() ? Number(molecularWeightDa) : undefined,
              molarExtinctionCoeff: molarExtinctionCoeff.trim() ? Number(molarExtinctionCoeff) : undefined,
              storageBuffer: textValue(storageBuffer),
              aliquotSizeUl: aliquotSizeUl.trim() ? Number(aliquotSizeUl) : undefined,
              proteinRefId: proteinRefId ? Number(proteinRefId) : undefined,
              plasmidRefId: plasmidRefId ? Number(plasmidRefId) : undefined,
              expressionSystem: textValue(expressionSystem),
              species: textValue(species),
              uniprotId: normalizedPrimaryUniProt,
              complexMembers: complexMembersPayload,
              available,
              preppedBy: textValue(preppedBy),
              preppedOn: preppedOn || undefined,
              aliquotCount: aliquotCount.trim() ? Number(aliquotCount) : undefined,
              location: textValue(location)
            }
          )
          : kind === "Expression"
            ? applyHierarchyMetadata({
                expressionPlasmidRefId: expressionPlasmidRefId ? Number(expressionPlasmidRefId) : undefined,
                expressionStrain: textValue(expressionStrain),
                virusRefId: virusRefId ? Number(virusRefId) : undefined,
                virusVolume: virusVolume.trim() ? Number(virusVolume) : undefined,
                startDate: textValue(startDate),
                harvestDate: textValue(harvestDate),
                volumePerFlaskL: volumePerFlaskL.trim() ? Number(volumePerFlaskL) : undefined,
                media: textValue(media),
                totalVolumeL: totalVolumeL.trim() ? Number(totalVolumeL) : undefined,
                iptgMm: iptgMm.trim() ? Number(iptgMm) : undefined,
                odInduction: odInduction.trim() ? Number(odInduction) : undefined,
                temperature: temperature.trim() ? Number(temperature) : undefined,
                inductionTime: textValue(inductionTime),
                aliquot: textValue(aliquot),
                yfpAtHarvest: textValue(yfpAtHarvest),
                purified,
                expressionComment: textValue(expressionComment),
                location: textValue(location)
              })
            : kind === "Primers"
              ? applyHierarchyMetadata({
                  primerId: textValue(primerId),
                  primerType: textValue(primerType),
                  primerSequence: textValue(primerSequence),
                  primerLength: primerLength.trim() ? Number(primerLength) : undefined,
                  primerMw: primerMw.trim() ? Number(primerMw) : undefined,
                  primerGcContent: primerGcContent.trim() ? Number(primerGcContent) : undefined,
                  primerTm: primerTm.trim() ? Number(primerTm) : undefined,
                  primerCompany: textValue(primerCompany),
                  primerPurification: textValue(primerPurification),
                  primerScaleUmol: primerScaleUmol.trim() ? Number(primerScaleUmol) : undefined,
                  primerYieldUg: primerYieldUg.trim() ? Number(primerYieldUg) : undefined,
                  primerYieldNmol: primerYieldNmol.trim() ? Number(primerYieldNmol) : undefined,
                  primerConcentrationUm: primerConcentrationUm.trim() ? Number(primerConcentrationUm) : undefined,
                  primerConcentrationNgUl: primerConcentrationNgUl.trim()
                    ? Number(primerConcentrationNgUl)
                    : undefined,
                  primerComment: textValue(primerComment)
                })
              : kind === "Cryo-EM Grid"
                ? applyHierarchyMetadata({
                    gridId: textValue(gridId),
                    gridProject: textValue(gridProject),
                    gridType: textValue(gridType),
                    gridMaterial: textValue(gridMaterial),
                    gridMeshSize: textValue(gridMeshSize),
                    gridHoleSize: textValue(gridHoleSize),
                    gridThickness: textValue(gridThickness),
                    gridLotNumber: textValue(gridLotNumber),
                    gridStorageLocation: textValue(gridStorageLocation),
                    gridStatus: textValue(gridStatus),
                    sampleRefId: sampleRefId ? Number(sampleRefId) : undefined,
                    sampleConcentration: textValue(sampleConcentration),
                    sampleBuffer: textValue(sampleBuffer),
                    sampleAdditives: textValue(sampleAdditives),
                    appliedVolumeUl: appliedVolumeUl.trim() ? Number(appliedVolumeUl) : undefined,
                    blotTimeS: blotTimeS.trim() ? Number(blotTimeS) : undefined,
                    blotForce: textValue(blotForce),
                    humidityPercent: humidityPercent.trim() ? Number(humidityPercent) : undefined,
                    temperatureC: temperatureC.trim() ? Number(temperatureC) : undefined,
                    plungeMedium: textValue(plungeMedium),
                    glowDischarge: textValue(glowDischarge),
                    iceQuality: textValue(iceQuality),
                    microscope: textValue(microscope),
                    sessionId: textValue(sessionId),
                    magnification: magnification.trim() ? Number(magnification) : undefined,
                    pixelSizeA: pixelSizeA.trim() ? Number(pixelSizeA) : undefined,
                    defocusRange: textValue(defocusRange),
                    doseEPerA2: doseEPerA2.trim() ? Number(doseEPerA2) : undefined,
                    moviesCollected: moviesCollected.trim() ? Number(moviesCollected) : undefined,
                    screeningNotes: textValue(screeningNotes),
                    bestAreas: textValue(bestAreas),
                    issues: textValue(issues),
                    linkedDatasets: textValue(linkedDatasets),
                    linkedReports: textValue(linkedReports)
                  })
                : kind === "Papers"
                  ? applyHierarchyMetadata({
                      paperTitle: (textValue(paperTitle) ?? name.trim()) || undefined,
                      paperAuthors: textValue(paperAuthors),
                      paperJournal: textValue(paperJournal),
                      paperYear: paperYear.trim() ? Number(paperYear) : undefined,
                      paperDoi: textValue(paperDoi),
                      paperUrl: textValue(paperUrl),
                      paperPdfUrl: textValue(paperPdfUrl),
                      paperAbstract: textValue(paperAbstract)
                    })
                : applyHierarchyMetadata(null);
    const paperSummary =
      kind === "Papers"
        ? buildPaperOneLineSummary({
            title: paperTitle || name,
            abstract: paperAbstract,
            journal: paperJournal,
            year: paperYear
          })
        : "";
    const payload = {
      name: effectiveName,
      kind,
      description: kind === "Papers" ? (description.trim() || paperSummary || null) : description.trim() || null,
      isPublic: isPublicEntry,
      metadata
    };
    try {
      setIsSaving(true);
      if (!editingId) {
        const { duplicates } = await checkRegistrySequenceDuplicates(payload);
        if (duplicates.length > 0) {
          setError(formatRegistrySequenceDuplicateMessage(duplicates));
          return;
        }
      }
      const result = editingId
        ? await onUpdate(editingId, payload)
        : await onCreate(payload);
      if (kind === "Protein preparation" && Array.isArray(complexMembersPayload) && complexMembersPayload.length > 0) {
        const persistedMembers =
          result && result.metadata && Array.isArray((result.metadata as { complexMembers?: unknown[] }).complexMembers)
            ? ((result.metadata as { complexMembers?: unknown[] }).complexMembers as unknown[])
            : [];
        const persistedUniProtCount = persistedMembers.filter(
          (member) =>
            member &&
            typeof member === "object" &&
            typeof (member as { uniprotId?: unknown }).uniprotId === "string" &&
            String((member as { uniprotId?: string }).uniprotId ?? "").trim().length > 0
        ).length;
        const expectedUniProtCount = complexMembersPayload.filter((member) => Boolean(member.uniprotId)).length;
        if (persistedMembers.length < complexMembersPayload.length || persistedUniProtCount < expectedUniProtCount) {
          setError(
            "Complex members did not persist on save. Please restart/update the server and try again."
          );
          return;
        }
      }
      let attachmentErrorMessage: string | null = null;
      const targetId = editingId ?? (result as { id?: number } | null)?.id;
      if (snapgeneFile && targetId) {
        try {
          const attachmentResult = await onUploadAttachment(targetId, snapgeneFile);
          let nextAttachmentList: Attachment[] | null = null;
          let uploadMeta: { proteinsExtracted?: boolean; proteinsError?: string } | undefined;
          if (Array.isArray(attachmentResult)) {
            setAttachments(attachmentResult);
            nextAttachmentList = attachmentResult;
          } else if (attachmentResult && typeof attachmentResult === "object") {
            const attachmentList = (attachmentResult as any).attachments;
            const registryItem = (attachmentResult as any).registryItem;
            uploadMeta = (attachmentResult as any).upload;
            if (Array.isArray(attachmentList)) {
              setAttachments(attachmentList);
              nextAttachmentList = attachmentList;
            }
            if (registryItem) {
              handleEdit(registryItem as RegistryItem);
            }
          }
          await maybeRecoverProteinsFromMap(targetId, snapgeneFile, nextAttachmentList, uploadMeta);
        } catch (attachmentError) {
          attachmentErrorMessage =
            attachmentError instanceof Error ? attachmentError.message : "Attachment upload failed.";
        }
      }
      if (attachmentErrorMessage) {
        setError(attachmentErrorMessage);
        return;
      }
      if (kind === "Primers" && targetId) {
        const desiredChildIds = new Set(normalizedChildLinks.map((link) => link.childRegistryId));
        const previousChildIds = new Set(initialPrimerChildIdsRef.current);
        const childrenToAdd = Array.from(desiredChildIds).filter((childId) => !previousChildIds.has(childId));
        const childrenToRemove = Array.from(previousChildIds).filter((childId) => !desiredChildIds.has(childId));
        const changedChildIds = Array.from(new Set([...childrenToAdd, ...childrenToRemove]));

        for (const childId of changedChildIds) {
          let childItem =
            hierarchyItemById.get(childId) ??
            viewerItems.find((item) => item.id === childId) ??
            null;
          if (!childItem) {
            childItem = await fetchRegistryItem(childId, true);
          }
          if (!childItem || childItem.kind !== "Plasmid") continue;

          const baseMetadata =
            childItem.metadata && typeof childItem.metadata === "object"
              ? ({ ...childItem.metadata } as Record<string, unknown>)
              : {};
          const nextParentLinks = parseParentLinks(baseMetadata)
            .filter((link) => link.parentRegistryId !== targetId)
            .map((link) => ({
              parentRegistryId: link.parentRegistryId,
              relation: link.relation?.trim() || undefined
            }));

          if (desiredChildIds.has(childId)) {
            const selectedRelation = normalizedChildLinks.find((link) => link.childRegistryId === childId)?.relation;
            const defaultRelation = inferDefaultParentRelation("Primers", "Plasmid");
            const relation = selectedRelation ?? defaultRelation ?? undefined;
            nextParentLinks.push({ parentRegistryId: targetId, relation });
          }

          const normalizedLinks = nextParentLinks
            .filter(
              (link, index, source) =>
                source.findIndex((candidate) => candidate.parentRegistryId === link.parentRegistryId) === index
            )
            .sort((left, right) => left.parentRegistryId - right.parentRegistryId);
          const nextMetadata = applyNormalizedParentLinksToMetadata(baseMetadata, normalizedLinks);

          await onUpdate(childItem.id, {
            name: childItem.name,
            kind: childItem.kind,
            description: childItem.description ?? null,
            isPublic: Boolean(childItem.isPublic),
            metadata: nextMetadata
          });
        }
      }
    setName("");
    setDescription("");
    setPlasmidId("");
    setPlasmidInsert("");
    setBackbone("");
    setResistance([]);
    setStatus("");
    setLocation("");
    setPrimers("");
    setConcentration("");
    setSequenced(false);
    setSequenceAA("");
    setPlasmidDnaSequence("");
    setProteinSequence("");
    setProteinChains([{ name: "", sequence: "" }]);
    setUniprotId("");
    setComplexMembers([]);
    setComments("");
    setDomains([]);
    setDomainsAutoSource(null);
    setConstructs([]);
    setKeyResidues([]);
    setMutations([]);
    setCrosslinks([]);
    setInteractions([]);
    setAliquotLabel("");
    setConcentrationMgMl("");
    setConcentrationUm("");
    setA260a280("");
    setMolecularWeightDa("");
    setMolarExtinctionCoeff("");
    setStorageBuffer("");
    setAliquotSizeUl("");
    setProteinRefId("");
    setPlasmidRefId("");
    setExpressionSystem("");
    setSpecies("");
    setAvailable(false);
    setPreppedBy("");
    setPreppedOn("");
    setAliquotCount("");
    setExpressionPlasmidRefId("");
    setExpressionStrain("");
    setVirusRefId("");
    setVirusVolume("");
    setStartDate("");
    setHarvestDate("");
    setVolumePerFlaskL("");
    setMedia("");
    setTotalVolumeL("");
    setIptgMm("");
    setOdInduction("");
    setTemperature("");
    setInductionTime("");
    setAliquot("");
    setYfpAtHarvest("");
    setPurified(false);
    setExpressionComment("");
    setPrimerId("");
    setPrimerType("");
    setPrimerSequence("");
    setPrimerLength("");
    setPrimerMw("");
    setPrimerGcContent("");
    setPrimerTm("");
    setPrimerCompany("");
    setPrimerPurification("");
    setPrimerScaleUmol("");
    setPrimerYieldUg("");
    setPrimerYieldNmol("");
    setPrimerConcentrationUm("");
    setPrimerConcentrationNgUl("");
    setPrimerComment("");
    setGridId("");
    setGridProject("");
    setGridType("");
    setGridMaterial("");
    setGridMeshSize("");
    setGridHoleSize("");
    setGridThickness("");
    setGridLotNumber("");
    setGridStorageLocation("");
    setGridStatus("");
    setSampleRefId("");
    setSampleConcentration("");
    setSampleBuffer("");
    setSampleAdditives("");
    setAppliedVolumeUl("");
    setBlotTimeS("");
    setBlotForce("");
    setHumidityPercent("");
    setTemperatureC("");
    setPlungeMedium("");
    setGlowDischarge("");
    setIceQuality("");
    setMicroscope("");
    setSessionId("");
    setMagnification("");
    setPixelSizeA("");
    setDefocusRange("");
    setDoseEPerA2("");
    setMoviesCollected("");
    setScreeningNotes("");
    setBestAreas("");
    setIssues("");
    setLinkedDatasets("");
    setLinkedReports("");
    resetPaperDraft();
    setPaperImportUrl("");
    setPaperImportDoi("");
    setPaperImportStatus(null);
    setParentLinks([]);
    setChildLinks([]);
    setParentCandidateId("");
    setChildCandidateId("");
    initialPrimerChildIdsRef.current = [];
    setIsPublicEntry(false);
    setEncodedProteins([]);
    setSnapgeneFile(null);
      if (!editingId && kind === "Plasmid" && result?.metadata && typeof result.metadata["plasmidId"] === "string") {
        setSuccess(`Created plasmid ID ${result.metadata["plasmidId"]}.`);
      } else if (!editingId && kind === "Primers" && result?.metadata && typeof result.metadata["primerId"] === "string") {
        setSuccess(`Created oligo ID ${result.metadata["primerId"]}.`);
      } else {
        setSuccess(editingId ? "Entry updated." : "Entry created.");
      }
      setSnapgeneStatus(null);
      setSnapgeneError(null);
      setEditingId(null);
      onCloseCreate();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Save failed.";
      setError(message);
    } finally {
      setIsSaving(false);
    }
  };

  const getPrimaryPrimerSuggestion = (primerSuggestions: SnapGenePrimerSuggestion[] | undefined) => {
    if (!Array.isArray(primerSuggestions) || primerSuggestions.length === 0) return null;
    return primerSuggestions
      .slice()
      .sort((left, right) => right.primerLength - left.primerLength)[0];
  };

  const applyPrimerSuggestion = (primer: SnapGenePrimerSuggestion) => {
    if (!name && primer.name.trim()) setName(primer.name.trim());
    if (!primerType && primer.primerType?.trim()) setPrimerType(primer.primerType.trim());
    setPrimerSequence(primer.primerSequence);
    setPrimerLength(String(primer.primerLength));
    setPrimerGcContent(formatPrimerStat(primer.primerGcContent, 2));
    setPrimerTm(formatPrimerStat(primer.primerTm, 2));
    setPrimerMw(formatPrimerStat(primer.primerMw, 2));
  };

  const applySnapgeneSuggestions = (payload: ParseRegistrySnapgeneResponse) => {
    const primaryPrimer = getPrimaryPrimerSuggestion(payload.primerSuggestions);
    if (kind === "Primers") {
      if (primaryPrimer) {
        applyPrimerSuggestion(primaryPrimer);
        setSnapgeneStatus(
          `Auto-filled oligo fields: ${primaryPrimer.name} (${primaryPrimer.primerLength} bp, Tm ${formatPrimerStat(primaryPrimer.primerTm, 2)}°C). Attachment will save on entry save.`
        );
      } else {
        setSnapgeneStatus("No oligo sequences detected in this sequence file.");
      }
      return;
    }

    const suggestions = payload?.suggestions ?? {};
    if (kind === "Plasmid" && typeof payload.sequence === "string") {
      setPlasmidDnaSequence(payload.sequence);
    }
    if (!name && typeof suggestions.name === "string" && suggestions.name.trim()) {
      setName(suggestions.name.trim());
    }
    if (!plasmidInsert && typeof suggestions.insert === "string" && suggestions.insert.trim()) {
      setPlasmidInsert(suggestions.insert.trim());
    }
    if (!sequenceAA && typeof suggestions.sequenceAA === "string" && suggestions.sequenceAA.trim()) {
      setSequenceAA(suggestions.sequenceAA.trim());
    }
    if (Array.isArray(payload?.encodedProteins)) {
      setEncodedProteins(hydrateEncodedProteins(payload.encodedProteins as EncodedProteinHydrateInput[]));
    }
    setSnapgeneStatus(null);
  };

  const handleSnapgeneFile = async (file: File) => {
    setSnapgeneError(null);
    setSnapgeneStatus("Parsing sequence file...");
    setSnapgeneFile(file);
    setPlasmidDnaSequence("");
    try {
      const result = await parseRegistrySnapgene(file);
      applySnapgeneSuggestions(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Sequence file parse failed.";
      setSnapgeneStatus(null);
      setSnapgeneError(message);
    }
  };

  const maybeRecoverProteinsFromMap = async (
    itemId: number,
    uploadedFile: File,
    attachmentList: Attachment[] | null | undefined,
    uploadMeta?: { proteinsExtracted?: boolean; proteinsError?: string }
  ) => {
    if (!isSequenceMapFileName(uploadedFile.name)) return;
    if (!Array.isArray(attachmentList) || attachmentList.length === 0) return;

    const shouldRecover =
      Boolean(uploadMeta?.proteinsError) ||
      uploadMeta?.proteinsExtracted === false ||
      encodedProteins.length === 0;
    if (!shouldRecover) return;

    const uploadedAttachment =
      attachmentList
        .filter((attachment) => attachment.fileName === uploadedFile.name)
        .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt))[0] ??
      attachmentList[0];
    if (!uploadedAttachment) return;

    try {
      const seqvizPayload = await parseAttachmentToSeqVizPayload(itemId, uploadedAttachment);
      const computed = await computeRegistryProteinsFromSeqviz(itemId, {
        name: seqvizPayload.name,
        seq: seqvizPayload.seq,
        annotations: seqvizPayload.annotations,
        overwrite: true,
        includeBackbone: true,
        sourceLabel: uploadedAttachment.fileName
      });
      const refreshed = await fetchRegistryItem(itemId, true);
      handleEdit(refreshed);
      if (computed.targetProteinCount > 0) {
        setSnapgeneStatus(
          `Recovered proteins from plasmid map (${computed.targetProteinCount} target protein${computed.targetProteinCount === 1 ? "" : "s"}).`
        );
      } else {
        setSnapgeneStatus("Recovered protein metadata from plasmid map.");
      }
    } catch (recoveryError) {
      const message = recoveryError instanceof Error ? recoveryError.message : "Fallback protein extraction failed.";
      setSnapgeneError(`Attachment uploaded, but map-based protein extraction failed: ${message}`);
    }
  };

  const handleEdit = (item: RegistryItem) => {
    setSelectedRegistryId(item.id);
    setEditingId(item.id);
    setSnapgeneStatus(null);
    setSnapgeneError(null);
    setSnapgeneFile(null);
    setPlasmidDnaSequence("");
    setPaperImportStatus(null);
    closeConnectionPicker();
    setIsPublicEntry(Boolean(item.isPublic));
    setName(item.name);
    setKind(item.kind === "Paper" ? "Papers" : item.kind);
    setDescription(item.description ?? "");
    const meta = item.metadata ?? {};
    setPaperTitle(typeof meta.paperTitle === "string" ? meta.paperTitle : item.name);
    setPaperAuthors(typeof meta.paperAuthors === "string" ? meta.paperAuthors : "");
    setPaperJournal(typeof meta.paperJournal === "string" ? meta.paperJournal : "");
    setPaperYear(
      meta.paperYear != null && Number.isFinite(Number(meta.paperYear)) ? String(meta.paperYear) : ""
    );
    setPaperDoi(typeof meta.paperDoi === "string" ? meta.paperDoi : "");
    setPaperUrl(typeof meta.paperUrl === "string" ? meta.paperUrl : "");
    setPaperPdfUrl(typeof meta.paperPdfUrl === "string" ? meta.paperPdfUrl : "");
    setPaperAbstract(typeof meta.paperAbstract === "string" ? meta.paperAbstract : "");
    setPaperImportUrl("");
    setPaperImportDoi("");
    const normalizedId =
      typeof meta.plasmidId === "string" && /^p[A-Z]{2,4}\d{4}$/.test(meta.plasmidId)
        ? meta.plasmidId
        : "";
    setPlasmidId(normalizedId);
    setPlasmidInsert(meta.insert ?? "");
    setBackbone(meta.backbone ?? "");
    setResistance(
      meta.resistance
        ? meta.resistance
            .split(",")
            .map((value) => value.trim())
            .filter(Boolean)
        : []
    );
    setStatus(meta.status ?? "");
    setLocation(meta.location ?? "");
    setPrimers(meta.primers ?? "");
    setConcentration(meta.concentrationNgUl != null ? String(meta.concentrationNgUl) : "");
    setSequenced(Boolean(meta.sequenced));
    setSequenceAA(meta.sequenceAA ?? "");
    setProteinSequence(meta.sequence ?? "");
    setProteinChains(
      hydrateProteinChains(meta.proteinChains as any[] | undefined, typeof meta.sequence === "string" ? meta.sequence : "")
    );
    setUniprotId(meta.uniprotId ?? "");
    setComplexMembers(hydrateComplexMembers(meta.complexMembers as any[] | undefined));
    setComments(meta.comments ?? "");
    setDomains(hydrateDomainRows(meta.domains as any[] | undefined));
    setDomainsAutoSource(null);
    setConstructs(
      Array.isArray(meta.constructs)
        ? meta.constructs.map((construct: any) => ({
            label: construct.label ?? "",
            range: construct.range ?? "",
            system: construct.system ?? "",
            status: construct.status ?? "",
            color: construct.color ?? ""
          }))
        : []
    );
    const mapTrackRows = (items: any[]) =>
      items.map((item) => ({
        label: item.label ?? "",
        position: item.position != null ? String(item.position) : "",
        color: item.color ?? "",
        description: item.description ?? ""
      }));
    setKeyResidues(Array.isArray(meta.keyResidues) ? mapTrackRows(meta.keyResidues) : []);
    setMutations(Array.isArray(meta.mutations) ? mapTrackRows(meta.mutations) : []);
    setCrosslinks(Array.isArray(meta.crosslinks) ? mapTrackRows(meta.crosslinks) : []);
    setInteractions(Array.isArray(meta.interactions) ? mapTrackRows(meta.interactions) : []);
    setAliquotLabel(meta.aliquotLabel ?? "");
    setConcentrationMgMl(meta.concentrationMgMl != null ? String(meta.concentrationMgMl) : "");
    setConcentrationUm(meta.concentrationUm != null ? String(meta.concentrationUm) : "");
    setA260a280(meta.a260a280 != null ? String(meta.a260a280) : "");
    setMolecularWeightDa(meta.molecularWeightDa != null ? String(meta.molecularWeightDa) : "");
    setMolarExtinctionCoeff(meta.molarExtinctionCoeff != null ? String(meta.molarExtinctionCoeff) : "");
    setStorageBuffer(meta.storageBuffer ?? "");
    setAliquotSizeUl(meta.aliquotSizeUl != null ? String(meta.aliquotSizeUl) : "");
    setProteinRefId(meta.proteinRefId != null ? String(meta.proteinRefId) : "");
    setPlasmidRefId(meta.plasmidRefId != null ? String(meta.plasmidRefId) : "");
    setExpressionSystem(meta.expressionSystem ?? "");
    setSpecies(meta.species ?? "");
    setAvailable(Boolean(meta.available));
    setPreppedBy(meta.preppedBy ?? "");
    setPreppedOn(meta.preppedOn ?? "");
    setAliquotCount(meta.aliquotCount != null ? String(meta.aliquotCount) : "");
    setExpressionPlasmidRefId(meta.expressionPlasmidRefId != null ? String(meta.expressionPlasmidRefId) : "");
    setExpressionStrain(meta.expressionStrain ?? "");
    setVirusRefId(meta.virusRefId != null ? String(meta.virusRefId) : "");
    setVirusVolume(meta.virusVolume != null ? String(meta.virusVolume) : "");
    setStartDate(meta.startDate ?? "");
    setHarvestDate(meta.harvestDate ?? "");
    setVolumePerFlaskL(meta.volumePerFlaskL != null ? String(meta.volumePerFlaskL) : "");
    setMedia(meta.media ?? "");
    setTotalVolumeL(meta.totalVolumeL != null ? String(meta.totalVolumeL) : "");
    setIptgMm(meta.iptgMm != null ? String(meta.iptgMm) : "");
    setOdInduction(meta.odInduction != null ? String(meta.odInduction) : "");
    setTemperature(meta.temperature != null ? String(meta.temperature) : "");
    setInductionTime(meta.inductionTime ?? "");
    setAliquot(meta.aliquot ?? "");
    setYfpAtHarvest(meta.yfpAtHarvest ?? "");
    setPurified(Boolean(meta.purified));
    setExpressionComment(meta.expressionComment ?? "");
    setPrimerId(meta.primerId ?? "");
    setPrimerType(meta.primerType ?? "");
    setPrimerSequence(meta.primerSequence ?? "");
    setPrimerLength(meta.primerLength != null ? String(meta.primerLength) : "");
    setPrimerMw(meta.primerMw != null ? String(meta.primerMw) : "");
    setPrimerGcContent(meta.primerGcContent != null ? String(meta.primerGcContent) : "");
    setPrimerTm(meta.primerTm != null ? String(meta.primerTm) : "");
    setPrimerCompany(meta.primerCompany ?? "");
    setPrimerPurification(meta.primerPurification ?? "");
    setPrimerScaleUmol(meta.primerScaleUmol != null ? String(meta.primerScaleUmol) : "");
    setPrimerYieldUg(meta.primerYieldUg != null ? String(meta.primerYieldUg) : "");
    setPrimerYieldNmol(meta.primerYieldNmol != null ? String(meta.primerYieldNmol) : "");
    setPrimerConcentrationUm(meta.primerConcentrationUm != null ? String(meta.primerConcentrationUm) : "");
    setPrimerConcentrationNgUl(meta.primerConcentrationNgUl != null ? String(meta.primerConcentrationNgUl) : "");
    setPrimerComment(meta.primerComment ?? "");
    setGridId(meta.gridId ?? "");
    setGridProject(meta.gridProject ?? "");
    setGridType(meta.gridType ?? "");
    setGridMaterial(meta.gridMaterial ?? "");
    setGridMeshSize(meta.gridMeshSize ?? "");
    setGridHoleSize(meta.gridHoleSize ?? "");
    setGridThickness(meta.gridThickness ?? "");
    setGridLotNumber(meta.gridLotNumber ?? "");
    setGridStorageLocation(meta.gridStorageLocation ?? "");
    setGridStatus(meta.gridStatus ?? "");
    setSampleRefId(meta.sampleRefId != null ? String(meta.sampleRefId) : "");
    setSampleConcentration(meta.sampleConcentration ?? "");
    setSampleBuffer(meta.sampleBuffer ?? "");
    setSampleAdditives(meta.sampleAdditives ?? "");
    setAppliedVolumeUl(meta.appliedVolumeUl != null ? String(meta.appliedVolumeUl) : "");
    setBlotTimeS(meta.blotTimeS != null ? String(meta.blotTimeS) : "");
    setBlotForce(meta.blotForce ?? "");
    setHumidityPercent(meta.humidityPercent != null ? String(meta.humidityPercent) : "");
    setTemperatureC(meta.temperatureC != null ? String(meta.temperatureC) : "");
    setPlungeMedium(meta.plungeMedium ?? "");
    setGlowDischarge(meta.glowDischarge ?? "");
    setIceQuality(meta.iceQuality ?? "");
    setMicroscope(meta.microscope ?? "");
    setSessionId(meta.sessionId ?? "");
    setMagnification(meta.magnification != null ? String(meta.magnification) : "");
    setPixelSizeA(meta.pixelSizeA != null ? String(meta.pixelSizeA) : "");
    setDefocusRange(meta.defocusRange ?? "");
    setDoseEPerA2(meta.doseEPerA2 != null ? String(meta.doseEPerA2) : "");
    setMoviesCollected(meta.moviesCollected != null ? String(meta.moviesCollected) : "");
    setScreeningNotes(meta.screeningNotes ?? "");
    setBestAreas(meta.bestAreas ?? "");
    setIssues(meta.issues ?? "");
    setLinkedDatasets(meta.linkedDatasets ?? "");
    setLinkedReports(meta.linkedReports ?? "");
    const existingParentLinks = parseParentLinks(meta as Record<string, unknown>).map((link) => ({
      parentRegistryId: link.parentRegistryId,
      relation: link.relation ?? ""
    }));
    setParentLinks(existingParentLinks);
    if (item.kind === "Primers" || item.kind === "Primer") {
      const linkedChildren = hierarchySourceItems
        .filter((candidate) => candidate.id !== item.id && (candidate.kind === "Plasmid" || candidate.kind === "plasmid"))
        .filter((candidate) =>
          parseParentLinks((candidate.metadata ?? null) as Record<string, unknown> | null).some(
            (link) => link.parentRegistryId === item.id
          )
        )
        .map((candidate) => ({ childRegistryId: candidate.id, relation: "feeds into" }));
      setChildLinks(linkedChildren);
      initialPrimerChildIdsRef.current = linkedChildren.map((link) => link.childRegistryId);
    } else {
      setChildLinks([]);
      initialPrimerChildIdsRef.current = [];
    }
    setParentCandidateId("");
    setChildCandidateId("");
    closeConnectionPicker();
    setEncodedProteins(
      Array.isArray(meta.encodedProteins) ? hydrateEncodedProteins(meta.encodedProteins) : []
    );
    setAttachments([]);
    if (item.id) {
      fetchRegistryAttachments(item.id)
        .then(setAttachments)
        .catch(() => setAttachments([]));
    }
    onOpenCreate();
  };

  const handleClose = () => {
    setSnapgeneStatus(null);
    setSnapgeneError(null);
    setSnapgeneFile(null);
    setPlasmidDnaSequence("");
    setPaperImportStatus(null);
    resetPaperDraft();
    setPaperImportUrl("");
    setPaperImportDoi("");
    setParentLinks([]);
    setChildLinks([]);
    setParentCandidateId("");
    setChildCandidateId("");
    initialPrimerChildIdsRef.current = [];
    setIsPublicEntry(false);
    onCloseCreate();
  };

  const handleOpenNewEntry = () => {
    setEditingId(null);
    setIsPublicEntry(false);
    setPaperImportStatus(null);
    resetPaperDraft();
    setPaperImportUrl("");
    setPaperImportDoi("");
    setParentLinks([]);
    setParentCandidateId("");
    setChildLinks([]);
    setChildCandidateId("");
    closeConnectionPicker();
    onOpenCreate();
  };

  const handleOpenRegistryShare = async (item: RegistryItem) => {
    if (item.canEdit === false) {
      setError("Only the owner can manage sharing for this registry entry.");
      return;
    }
    setRegistryShareTarget(item);
    setRegistryShareStatus(null);
    setRegistryShareItems([]);
    setRegistryShareUsers([]);
    setRegistryShareSelectedUserIds([]);
    setRegistryShareAllUsers(false);
    setRegistrySharePickerOpen(false);
    setRegistryShareOpen(true);
    try {
      const [users, shares] = await Promise.all([fetchUsers(), fetchRegistryShares(item.id)]);
      setRegistryShareUsers(users);
      setRegistryShareItems(shares);
    } catch (shareError) {
      const message = shareError instanceof Error ? shareError.message : "Unable to load sharing settings.";
      setRegistryShareStatus(message);
    }
  };

  const handleRegistryShareSave = async () => {
    if (!registryShareTarget) return;
    const candidateIds = registryShareAllUsers
      ? registryShareCandidateUsers.map((candidate) => candidate.id)
      : registryShareSelectedUserIds;
    const uniqueCandidateIds = Array.from(new Set(candidateIds));
    if (uniqueCandidateIds.length === 0) {
      setRegistryShareStatus("Select users or enable share with all users.");
      return;
    }
    try {
      const results = await Promise.allSettled(
        uniqueCandidateIds.map((userId) => createRegistryShare(registryShareTarget.id, { userId }))
      );
      const updatedShares = await fetchRegistryShares(registryShareTarget.id);
      setRegistryShareItems(updatedShares);
      setRegistryShareSelectedUserIds([]);
      setRegistryShareAllUsers(false);
      setRegistrySharePickerOpen(false);
      const succeeded = results.filter((result) => result.status === "fulfilled").length;
      const failed = results.length - succeeded;
      if (failed === 0) {
        setRegistryShareStatus(`Shared with ${succeeded} user${succeeded === 1 ? "" : "s"}.`);
      } else {
        setRegistryShareStatus(`Shared with ${succeeded}/${results.length} users. ${failed} failed.`);
      }
    } catch (shareError) {
      const message = shareError instanceof Error ? shareError.message : "Unable to share registry entry.";
      setRegistryShareStatus(message);
    }
  };

  const handleRegistryShareRemove = async (shareId: number) => {
    if (!registryShareTarget) return;
    try {
      await deleteRegistryShare(registryShareTarget.id, shareId);
      const updatedShares = await fetchRegistryShares(registryShareTarget.id);
      setRegistryShareItems(updatedShares);
      setRegistryShareStatus(null);
    } catch (shareError) {
      const message = shareError instanceof Error ? shareError.message : "Unable to remove share.";
      setRegistryShareStatus(message);
    }
  };

  const handleDeleteRegistryItem = async (item: Pick<RegistryItem, "id" | "name" | "canEdit">) => {
    if (item.canEdit === false) {
      setError("Only the owner can delete this registry entry.");
      return;
    }
    const confirmed = window.confirm(`Delete "${item.name}"? This cannot be undone.`);
    if (!confirmed) return;
    setError(null);
    setSuccess(null);
    setIsDeleting(true);
    try {
      await onDelete(item.id);
      if (editingId === item.id) {
        setEditingId(null);
        setAttachments([]);
        setEntryLinks([]);
        onCloseCreate();
      }
      if (selectedRegistryId === item.id) {
        setSelectedRegistryId(null);
      }
      setSuccess(`Deleted "${item.name}".`);
    } catch (deleteError) {
      const message = deleteError instanceof Error ? deleteError.message : "Delete failed.";
      setError(message);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleResolvePaperImport = async () => {
    if (!paperImportUrl.trim() && !paperImportDoi.trim()) {
      setPaperImportStatus("Provide a paper URL or DOI.");
      return;
    }
    setPaperImportStatus("Importing paper metadata...");
    try {
      const response = await resolveRegistryPaperMetadata({
        url: paperImportUrl.trim() || undefined,
        doi: paperImportDoi.trim() || undefined
      });
      setPaperTitle(response.title ?? "");
      setName(response.title ?? name);
      setPaperAuthors(Array.isArray(response.authors) ? response.authors.join(", ") : "");
      setPaperJournal(response.journal ?? "");
      setPaperYear(response.year != null ? String(response.year) : "");
      setPaperDoi(response.doi ?? "");
      setPaperUrl(response.url ?? "");
      setPaperPdfUrl(response.pdfUrl ?? "");
      setPaperAbstract(response.abstract ?? "");
      setDescription(
        buildPaperOneLineSummary({
          title: response.title ?? "",
          abstract: response.abstract ?? "",
          journal: response.journal ?? "",
          year: response.year != null ? String(response.year) : ""
        })
      );
      setPaperImportUrl("");
      setPaperImportDoi("");
      setPaperImportStatus(`Imported: ${response.title}`);
    } catch (paperError) {
      const message = paperError instanceof Error ? paperError.message : "Paper import failed.";
      setPaperImportStatus(message);
    }
  };

  const resistanceOptions = ["Kan", "Amp", "Gen", "Spec", "Cam"];

  const backboneOptions = [
    "1-B",
    "1-C",
    "438-A",
    "438-B",
    "438-C",
    "438-D",
    "438-F",
    "438-E",
    "438-H",
    "438-G",
    "pUC19"
  ];

  const createDomainRow = (): DomainRow => ({
    name: "",
    start: "",
    end: "",
    color: "",
    description: "",
    status: ""
  });

  const createTrackItemRow = (): TrackItemRow => ({
    label: "",
    position: "",
    color: "",
    description: ""
  });

  const createConstructRow = (): ConstructRow => ({
    label: "",
    range: "",
    system: "",
    status: "",
    color: ""
  });

  const createComplexMemberRow = (): ComplexMemberRow => ({
    name: "",
    uniprotId: "",
    stoichiometry: ""
  });

  const createProteinChainRow = (): ProteinChainRow => ({
    name: "",
    sequence: ""
  });

  const hydrateDomainRows = (input: any[] | undefined) =>
    Array.isArray(input)
      ? input.map((domain: any) => ({
          name: domain.name ?? "",
          start: domain.start != null ? String(domain.start) : "",
          end: domain.end != null ? String(domain.end) : "",
          color: domain.color ?? "",
          description: domain.description ?? "",
          status: domain.status ?? ""
        }))
      : [];

  const hydrateEncodedProteins = (proteins: EncodedProteinHydrateInput[]): EncodedProtein[] =>
    proteins.map((protein) => ({
      ...protein,
      domains: hydrateDomainRows((protein as { domains?: any[] }).domains)
    }));

  const hydrateComplexMembers = (input: any[] | undefined): ComplexMemberRow[] =>
    Array.isArray(input)
      ? input
          .map((member: any) => ({
            name: typeof member?.name === "string" ? member.name : "",
            uniprotId: typeof member?.uniprotId === "string" ? member.uniprotId : "",
            stoichiometry:
              member?.stoichiometry != null && Number.isFinite(Number(member.stoichiometry))
                ? String(member.stoichiometry)
                : ""
          }))
          .filter((member) => member.name || member.uniprotId || member.stoichiometry)
      : [];

  const hydrateProteinChains = (input: any[] | undefined, legacySequence: string): ProteinChainRow[] => {
    if (Array.isArray(input) && input.length > 0) {
      return input
        .map((chain: any) => ({
          name: typeof chain?.name === "string" ? chain.name : "",
          sequence: typeof chain?.sequence === "string" ? chain.sequence : ""
        }))
        .filter((chain) => chain.name || chain.sequence);
    }
    return legacySequence.trim()
      ? [{ name: "Chain A", sequence: legacySequence }]
      : [{ name: "", sequence: "" }];
  };

  const updateDomain = (index: number, field: keyof DomainRow, value: string) => {
    setDomainsAutoSource(null);
    setDomains((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, [field]: value } : row))
    );
  };

  const addDomain = () => {
    setDomainsAutoSource(null);
    setDomains((prev) => [...prev, createDomainRow()]);
  };
  const removeDomain = (index: number) => {
    setDomainsAutoSource(null);
    setDomains((prev) => prev.filter((_, idx) => idx !== index));
  };

  const updateTrackItems = (
    setter: React.Dispatch<React.SetStateAction<TrackItemRow[]>>,
    index: number,
    field: keyof TrackItemRow,
    value: string
  ) => {
    setter((prev) => prev.map((row, idx) => (idx === index ? { ...row, [field]: value } : row)));
  };

  const addTrackItem = (setter: React.Dispatch<React.SetStateAction<TrackItemRow[]>>) => {
    setter((prev) => [...prev, createTrackItemRow()]);
  };

  const removeTrackItem = (setter: React.Dispatch<React.SetStateAction<TrackItemRow[]>>, index: number) => {
    setter((prev) => prev.filter((_, idx) => idx !== index));
  };

  const updateConstruct = (index: number, field: keyof ConstructRow, value: string) => {
    setConstructs((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, [field]: value } : row))
    );
  };

  const addConstruct = () => setConstructs((prev) => [...prev, createConstructRow()]);
  const removeConstruct = (index: number) => setConstructs((prev) => prev.filter((_, idx) => idx !== index));

  const updateComplexMember = (index: number, field: keyof ComplexMemberRow, value: string) => {
    setComplexMembers((prev) => prev.map((row, idx) => (idx === index ? { ...row, [field]: value } : row)));
  };

  const addComplexMember = () => setComplexMembers((prev) => [...prev, createComplexMemberRow()]);
  const removeComplexMember = (index: number) => setComplexMembers((prev) => prev.filter((_, idx) => idx !== index));

  const updateProteinChain = (index: number, field: keyof ProteinChainRow, value: string) => {
    setProteinChains((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, [field]: value } : row))
    );
  };
  const addProteinChain = () => setProteinChains((prev) => [...prev, createProteinChainRow()]);
  const removeProteinChain = (index: number) => setProteinChains((prev) => prev.filter((_, idx) => idx !== index));

  const renderTrackEditor = (
    title: string,
    rows: TrackItemRow[],
    setter: React.Dispatch<React.SetStateAction<TrackItemRow[]>>
  ) => (
    <div className="annotation-section">
      <div className="annotation-section-header">
        <span>{title}</span>
        <button
          type="button"
          className="ghost small annotation-button"
          onClick={() => addTrackItem(setter)}
        >
          Add
        </button>
      </div>
      {rows.length === 0 ? (
        <div className="annotation-empty">No items yet.</div>
      ) : (
        <div className="annotation-grid">
          <div className="annotation-row track header">
            <span>Label</span>
            <span>Pos</span>
            <span>Color</span>
            <span>Description</span>
            <span />
          </div>
          {rows.map((row, index) => (
            <div key={`${title}-${index}`} className="annotation-row track">
              <input
                value={row.label}
                onChange={(event) => updateTrackItems(setter, index, "label", event.target.value)}
                placeholder="Label"
              />
              <input
                type="number"
                value={row.position}
                onChange={(event) => updateTrackItems(setter, index, "position", event.target.value)}
                placeholder="Pos"
              />
              <input
                value={row.color}
                onChange={(event) => updateTrackItems(setter, index, "color", event.target.value)}
                placeholder="#hex"
              />
              <input
                value={row.description}
                onChange={(event) => updateTrackItems(setter, index, "description", event.target.value)}
                placeholder="Description"
              />
              <button
                type="button"
                className="ghost small annotation-button"
                onClick={() => removeTrackItem(setter, index)}
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  const addParentLink = (parentId: number | null) => {
    if (!parentId || !Number.isInteger(parentId) || parentId <= 0) return;
    setParentLinks((prev) => {
      if (prev.some((link) => link.parentRegistryId === parentId)) return prev;
      const inferredRelation = inferDefaultParentRelation(hierarchyKindById.get(parentId), kind);
      return [...prev, { parentRegistryId: parentId, ...(inferredRelation ? { relation: inferredRelation } : {}) }];
    });
  };

  const updateParentLinkRelation = (parentId: number, relation: string) => {
    setParentLinks((prev) =>
      prev.map((link) => (link.parentRegistryId === parentId ? { ...link, relation } : link))
    );
  };

  const removeParentLink = (parentId: number) => {
    setParentLinks((prev) => prev.filter((link) => link.parentRegistryId !== parentId));
  };

  const addChildLink = (childId: number | null) => {
    if (!childId || !Number.isInteger(childId) || childId <= 0) return;
    setChildLinks((prev) => {
      if (prev.some((link) => link.childRegistryId === childId)) return prev;
      return [...prev, { childRegistryId: childId, relation: "feeds into" }];
    });
  };

  const updateChildLinkRelation = (childId: number, relation: string) => {
    setChildLinks((prev) =>
      prev.map((link) => (link.childRegistryId === childId ? { ...link, relation } : link))
    );
  };

  const removeChildLink = (childId: number) => {
    setChildLinks((prev) => prev.filter((link) => link.childRegistryId !== childId));
  };

  const cleanText = (value: string) => {
    const trimmed = value.trim();
    return trimmed ? trimmed : undefined;
  };

  const buildComplexMembersMetadata = (isEditing: boolean) => {
    const entries = complexMembers
      .map((member) => {
        const name = cleanText(member.name);
        const normalizedUniProt = cleanText(member.uniprotId)?.toUpperCase();
        const hasStoichiometry = member.stoichiometry.trim().length > 0;
        const stoichiometry = hasStoichiometry ? Number(member.stoichiometry) : undefined;
        if (!name && !normalizedUniProt && stoichiometry == null) return null;
        return {
          name,
          uniprotId: normalizedUniProt,
          stoichiometry
        };
      })
      .filter(Boolean) as Array<{
      name?: string;
      uniprotId?: string;
      stoichiometry?: number;
    }>;
    if (entries.length === 0) return isEditing ? [] : undefined;
    return entries;
  };

  const buildDomainMetadata = (isEditing: boolean) => {
    const entries = domains
      .map((row) => {
        const start = Number(row.start);
        const end = Number(row.end);
        if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
        return {
          name: cleanText(row.name),
          start,
          end,
          color: cleanText(row.color),
          description: cleanText(row.description),
          status: cleanText(row.status)
        };
      })
      .filter(Boolean) as Array<{
      name?: string;
      start: number;
      end: number;
      color?: string;
      description?: string;
      status?: string;
    }>;

    if (entries.length === 0) return isEditing ? [] : undefined;
    return entries;
  };

  const buildDomainMetadataFromRows = (rows: DomainRow[], isEditing: boolean) => {
    const entries = rows
      .map((row) => {
        const start = Number(row.start);
        const end = Number(row.end);
        if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
        return {
          name: cleanText(row.name),
          start,
          end,
          color: cleanText(row.color),
          description: cleanText(row.description),
          status: cleanText(row.status)
        };
      })
      .filter(Boolean) as Array<{
      name?: string;
      start: number;
      end: number;
      color?: string;
      description?: string;
      status?: string;
    }>;

    if (entries.length === 0) return isEditing ? [] : undefined;
    return entries;
  };

  const buildTrackMetadata = (rows: TrackItemRow[], isEditing: boolean) => {
    const entries = rows
      .map((row) => {
        const position = Number(row.position);
        if (!Number.isFinite(position)) return null;
        return {
          label: cleanText(row.label),
          position,
          color: cleanText(row.color),
          description: cleanText(row.description)
        };
      })
      .filter(Boolean) as Array<{
      label?: string;
      position: number;
      color?: string;
      description?: string;
    }>;
    if (entries.length === 0) return isEditing ? [] : undefined;
    return entries;
  };

  const buildConstructMetadata = (isEditing: boolean) => {
    const entries = constructs
      .map((row) => {
        const label = cleanText(row.label);
        const range = cleanText(row.range);
        const system = cleanText(row.system);
        const statusValue = cleanText(row.status);
        const color = cleanText(row.color);
        if (!label && !range && !system && !statusValue && !color) return null;
        return {
          label,
          range,
          system,
          status: statusValue,
          color
        };
      })
      .filter(Boolean) as Array<{
      label?: string;
      range?: string;
      system?: string;
      status?: string;
      color?: string;
    }>;
    if (entries.length === 0) return isEditing ? [] : undefined;
    return entries;
  };

  const fetchUniProtDomains = async (id: string) => {
    const normalized = id.trim().toUpperCase();
    if (!normalized) return [];
    try {
      const response = await fetch(`/api/uniprot/${normalized}/domains`);
      if (!response.ok) return [];
      const payload = await response.json();
      if (!payload || !Array.isArray(payload.domains)) return [];
      return payload.domains.map((domain: any) => ({
        name: domain.name ?? "",
        start: domain.start != null ? String(domain.start) : "",
        end: domain.end != null ? String(domain.end) : "",
        color: domain.color ?? "",
        description: domain.description ?? "",
        status: domain.status ?? ""
      })) as DomainRow[];
    } catch {
      return [];
    }
  };

  useEffect(() => {
    if (kind !== "Primers") return;
    const stats = computePrimerStatsFromSequence(primerSequence);
    if (!stats) {
      if (!primerSequence.trim()) {
        setPrimerLength((prev) => (prev ? "" : prev));
        setPrimerGcContent((prev) => (prev ? "" : prev));
        setPrimerTm((prev) => (prev ? "" : prev));
        setPrimerMw((prev) => (prev ? "" : prev));
      }
      return;
    }
    const nextLength = String(stats.primerLength);
    const nextGc = formatPrimerStat(stats.primerGcContent, 2);
    const nextTm = formatPrimerStat(stats.primerTm, 2);
    const nextMw = formatPrimerStat(stats.primerMw, 2);
    setPrimerLength((prev) => (prev === nextLength ? prev : nextLength));
    setPrimerGcContent((prev) => (prev === nextGc ? prev : nextGc));
    setPrimerTm((prev) => (prev === nextTm ? prev : nextTm));
    setPrimerMw((prev) => (prev === nextMw ? prev : nextMw));
  }, [kind, primerSequence]);

  useEffect(() => {
    if (kind === "Primers") return;
    setChildLinks([]);
    setChildCandidateId("");
    initialPrimerChildIdsRef.current = [];
  }, [kind]);

  useEffect(() => {
    if (!selectedHierarchyItem || !isPrimerKind(selectedHierarchyItem.kind)) {
      setSelectedPrimerMapPlasmidId(null);
    }
  }, [selectedHierarchyItem]);

  useEffect(() => {
    const normalized = uniprotId.trim().toUpperCase();
    if (!normalized || normalized.length < 6) return;
    const shouldPopulate =
      domains.length === 0 || (domainsAutoSource !== null && domainsAutoSource !== normalized);
    if (!shouldPopulate) return;
    const timer = setTimeout(async () => {
      const fetched = await fetchUniProtDomains(normalized);
      if (fetched.length > 0) {
        setDomains(fetched);
        setDomainsAutoSource(normalized);
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [uniprotId, domains.length, domainsAutoSource]);

  const handlePlasmidMapMouseMove = (event: React.MouseEvent<HTMLDivElement>) => {
    const target = event.target;
    if (!(target instanceof Element)) {
      setPlasmidMapTooltip(null);
      return;
    }
    const hoveredElement = target.closest(".la-vz-annotation, .la-vz-circular-label, .la-vz-annotation-label, .la-vz-label-line");
    if (!(hoveredElement instanceof Element)) {
      setPlasmidMapTooltip(null);
      return;
    }
    const annotationId =
      hoveredElement.getAttribute("id") ??
      hoveredElement.parentElement?.querySelector(".la-vz-circular-label[id]")?.getAttribute("id");
    if (!annotationId) {
      setPlasmidMapTooltip(null);
      return;
    }
    const annotation = selectedPlasmidMapById.get(annotationId);
    if (!annotation) {
      setPlasmidMapTooltip(null);
      return;
    }

    const tooltipBounds = plasmidMapTooltipRef.current?.getBoundingClientRect();
    if (tooltipBounds && tooltipBounds.width > 0 && tooltipBounds.height > 0) {
      plasmidMapTooltipSizeRef.current = { width: tooltipBounds.width, height: tooltipBounds.height };
    }

    const viewportPadding = 10;
    const cursorOffset = 14;
    const tooltipWidth = plasmidMapTooltipSizeRef.current.width;
    const tooltipHeight = plasmidMapTooltipSizeRef.current.height;

    let x = event.clientX + cursorOffset;
    let y = event.clientY + cursorOffset;
    if (x + tooltipWidth + viewportPadding > window.innerWidth) {
      x = event.clientX - tooltipWidth - cursorOffset;
    }
    if (y + tooltipHeight + viewportPadding > window.innerHeight) {
      y = event.clientY - tooltipHeight - cursorOffset;
    }

    const maxX = Math.max(viewportPadding, window.innerWidth - tooltipWidth - viewportPadding);
    const maxY = Math.max(viewportPadding, window.innerHeight - tooltipHeight - viewportPadding);
    x = Math.max(viewportPadding, Math.min(maxX, x));
    y = Math.max(viewportPadding, Math.min(maxY, y));
    setPlasmidMapTooltip({ x, y, annotation });
  };

  const handlePlasmidMapMouseLeave = () => {
    setPlasmidMapTooltip(null);
  };

  const handlePlasmidSequenceViewerClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!isPrimerSequenceFocusMode) return;
    const target = event.target;
    if (!(target instanceof Element)) {
      setSelectedLinearPrimerTooltipId(null);
      return;
    }
    const primerElement = target.closest(".la-vz-primer, .la-vz-primer-label");
    if (!(primerElement instanceof Element)) {
      setSelectedLinearPrimerTooltipId(null);
      return;
    }
    const annotationId = primerElement.getAttribute("id");
    if (!annotationId) {
      setSelectedLinearPrimerTooltipId(null);
      return;
    }
    const annotation = selectedPlasmidMapById.get(annotationId);
    if (!annotation || !isPrimerAnnotationType(annotation.type, annotation.name)) {
      setSelectedLinearPrimerTooltipId(null);
      return;
    }
    setSelectedLinearPrimerTooltipId(annotationId);
  };

  const handleSplitResizeStart = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || viewerMode !== "split") return;
    if (typeof window !== "undefined" && window.matchMedia(`(max-width: ${REGISTRY_SPLIT_BREAKPOINT_PX}px)`).matches) {
      return;
    }
    const rect = splitContainerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= REGISTRY_SPLIT_MIN_TABLE_WIDTH_PX + REGISTRY_SPLIT_MIN_HIERARCHY_WIDTH_PX) {
      return;
    }
    splitResizeStateRef.current = { pointerId: event.pointerId };
    setIsSplitResizing(true);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    event.preventDefault();
  };

  const formatLinkedRegistryLabel = (value: unknown, formatter?: (item: RegistryItem) => string) => {
    const parsed =
      typeof value === "number"
        ? value
        : typeof value === "string"
          ? Number.parseInt(value, 10)
          : Number.NaN;
    if (!Number.isInteger(parsed) || parsed <= 0) return "—";
    const linked = itemsById.get(parsed);
    if (!linked) return `#${parsed}`;
    return formatter ? formatter(linked) : linked.name;
  };

  const formatPlasmidReferenceLabel = (value: unknown) =>
    formatLinkedRegistryLabel(value, (linked) =>
      linked.metadata?.plasmidId ? `${linked.name} (${linked.metadata.plasmidId})` : linked.name
    );

  const renderRegistryPrimaryCell = (item: RegistryItem) => (
    <div className="registry-row-primary">
      <span className="registry-row-primary-title">
        {item.name}
        {item.isPublic ? <span className="registry-public-badge">Public</span> : null}
      </span>
      {entryLinkCountByRegistryId.get(item.id) ? (
        <button
          type="button"
          className="ghost small registry-row-link-indicator"
          title="View linked notebook entries"
          onClick={(event) => {
            event.stopPropagation();
            openLinkedNotebookPopup(item);
          }}
        >
          ↔ Linked notebooks ({entryLinkCountByRegistryId.get(item.id)})
        </button>
      ) : (
        <span className="registry-row-link-empty">↔ No linked notebooks</span>
      )}
    </div>
  );

  const renderRegistryActionsCell = (item: RegistryItem) => (
    <div className="registry-row-actions">
      <button
        className="ghost small"
        type="button"
        disabled={item.canEdit === false}
        onClick={(event) => {
          event.stopPropagation();
          handleEdit(item);
        }}
      >
        Edit
      </button>
      <button
        className="ghost small"
        type="button"
        disabled={item.canEdit === false}
        onClick={(event) => {
          event.stopPropagation();
          void handleOpenRegistryShare(item);
        }}
      >
        Share
      </button>
      <button
        className="danger small"
        type="button"
        disabled={item.canEdit === false || isDeleting}
        onClick={(event) => {
          event.stopPropagation();
          void handleDeleteRegistryItem(item);
        }}
      >
        Delete
      </button>
    </div>
  );

  const registryTableColumnsByTab: Record<string, RegistryTableColumnDef[]> = {
    All: [
      { id: "name", label: "Name", width: "minmax(220px, 1.55fr)", minWidth: 220, alwaysVisible: true, renderCell: renderRegistryPrimaryCell },
      { id: "kind", label: "Kind", width: "minmax(120px, 0.8fr)", minWidth: 120, renderCell: (item) => <span className="registry-kind-badge"><KindDot kind={item.kind} />{displayRegistryKindLabel(item.kind)}</span> },
      {
        id: "description",
        label: "Description",
        width: "minmax(220px, 1.3fr)",
        minWidth: 220,
        wrap: true,
        renderCell: (item) =>
          item.kind === "Plasmid" && item.metadata
            ? [item.metadata.insert, item.metadata.backbone, item.metadata.resistance].filter(Boolean).join(" • ") || "—"
            : item.description || "—"
      },
      {
        id: "added",
        label: "Added",
        width: "8rem",
        minWidth: 96,
        renderCell: (item) => new Date(item.createdAt).toLocaleDateString()
      },
      {
        id: "actions",
        label: "Actions",
        width: "16rem",
        minWidth: 210,
        className: "registry-row-cell-actions",
        renderCell: renderRegistryActionsCell
      }
    ],
    Protein: [
      { id: "name", label: "Name", width: "minmax(220px, 1.55fr)", minWidth: 220, alwaysVisible: true, renderCell: renderRegistryPrimaryCell },
      { id: "proteinChains", label: "Chains", width: "minmax(300px, 2fr)", minWidth: 300, wrap: true, renderCell: (item) => {
        const chains = item.metadata?.proteinChains;
        if (Array.isArray(chains) && chains.length > 0) {
          return chains.map((chain) => `${chain.name}: ${chain.sequence}`).join(" • ");
        }
        return item.metadata?.sequence || "—";
      } },
      { id: "added", label: "Added", width: "8rem", minWidth: 96, renderCell: (item) => new Date(item.createdAt).toLocaleDateString() },
      { id: "actions", label: "Actions", width: "16rem", minWidth: 210, className: "registry-row-cell-actions", renderCell: renderRegistryActionsCell }
    ],
    Plasmid: [
      { id: "name", label: "Name", width: "minmax(220px, 1.6fr)", minWidth: 220, alwaysVisible: true, renderCell: renderRegistryPrimaryCell },
      { id: "plasmidId", label: "ID", width: "minmax(120px, 0.95fr)", minWidth: 120, renderCell: (item) => item.metadata?.plasmidId || "—" },
      { id: "insert", label: "Insert", width: "minmax(160px, 0.95fr)", minWidth: 160, wrap: true, renderCell: (item) => item.metadata?.insert || "—" },
      { id: "backbone", label: "Backbone", width: "minmax(160px, 0.95fr)", minWidth: 160, wrap: true, renderCell: (item) => item.metadata?.backbone || "—" },
      { id: "resistance", label: "Resistance", width: "minmax(150px, 0.95fr)", minWidth: 150, wrap: true, renderCell: (item) => item.metadata?.resistance || "—" },
      { id: "status", label: "Status", width: "minmax(120px, 0.95fr)", minWidth: 120, renderCell: (item) => item.metadata?.status || "—" },
      { id: "actions", label: "Actions", width: "16rem", minWidth: 210, className: "registry-row-cell-actions", renderCell: renderRegistryActionsCell }
    ],
    "Protein preparation": [
      { id: "name", label: "Name", width: "minmax(220px, 1.55fr)", minWidth: 220, alwaysVisible: true, renderCell: renderRegistryPrimaryCell },
      { id: "aliquotLabel", label: "Aliquot label", width: "minmax(140px, 0.9fr)", minWidth: 140, renderCell: (item) => item.metadata?.aliquotLabel || "—" },
      { id: "proteinRefId", label: "Protein", width: "minmax(170px, 0.9fr)", minWidth: 170, renderCell: (item) => {
        if (item.metadata?.proteinRefId == null) return "—";
        const linked = itemsById.get(item.metadata.proteinRefId);
        return linked?.name || `#${item.metadata.proteinRefId}`;
      } },
      { id: "concentrationMgMl", label: "Conc (mg/mL)", width: "minmax(120px, 0.9fr)", minWidth: 120, renderCell: (item) => item.metadata?.concentrationMgMl != null ? `${item.metadata.concentrationMgMl} mg/mL` : "—" },
      { id: "concentrationUm", label: "Conc (uM)", width: "minmax(110px, 0.9fr)", minWidth: 110, renderCell: (item) => item.metadata?.concentrationUm != null ? `${item.metadata.concentrationUm} uM` : "—" },
      { id: "a260a280", label: "A260/A280", width: "minmax(100px, 0.9fr)", minWidth: 100, renderCell: (item) => item.metadata?.a260a280 ?? "—" },
      { id: "molecularWeightDa", label: "MW (Da)", width: "minmax(110px, 0.9fr)", minWidth: 110, renderCell: (item) => item.metadata?.molecularWeightDa != null ? item.metadata.molecularWeightDa : "—" },
      { id: "molarExtinctionCoeff", label: "Ext coeff", width: "minmax(110px, 0.9fr)", minWidth: 110, renderCell: (item) => item.metadata?.molarExtinctionCoeff != null ? item.metadata.molarExtinctionCoeff : "—" },
      { id: "storageBuffer", label: "Storage buffer", width: "minmax(180px, 0.9fr)", minWidth: 180, wrap: true, renderCell: (item) => item.metadata?.storageBuffer || "—" },
      { id: "aliquotSizeUl", label: "Aliquot size", width: "minmax(110px, 0.9fr)", minWidth: 110, renderCell: (item) => item.metadata?.aliquotSizeUl != null ? `${item.metadata.aliquotSizeUl} uL` : "—" },
      { id: "plasmidRefId", label: "Plasmid", width: "minmax(170px, 0.9fr)", minWidth: 170, renderCell: (item) => formatPlasmidReferenceLabel(item.metadata?.plasmidRefId) },
      { id: "expressionSystem", label: "Expression system", width: "minmax(160px, 0.9fr)", minWidth: 160, renderCell: (item) => item.metadata?.expressionSystem || "—" },
      { id: "species", label: "Species", width: "minmax(120px, 0.9fr)", minWidth: 120, renderCell: (item) => item.metadata?.species || "—" },
      { id: "complexMembers", label: "Complex", width: "minmax(180px, 0.9fr)", minWidth: 180, wrap: true, renderCell: (item) => getRegistryFieldValue(item, "complexMembers") || "—" },
      { id: "available", label: "Available", width: "minmax(95px, 0.9fr)", minWidth: 95, renderCell: (item) => <span className={`seq-icon ${item.metadata?.available ? "on" : "off"}`}>{item.metadata?.available ? "✓" : "—"}</span> },
      { id: "preppedBy", label: "Prepped by", width: "minmax(120px, 0.9fr)", minWidth: 120, renderCell: (item) => item.metadata?.preppedBy || "—" },
      { id: "preppedOn", label: "Prepped on", width: "minmax(110px, 0.9fr)", minWidth: 110, renderCell: (item) => item.metadata?.preppedOn ? new Date(item.metadata.preppedOn).toLocaleDateString() : "—" },
      { id: "aliquotCount", label: "# Aliquots", width: "minmax(100px, 0.9fr)", minWidth: 100, renderCell: (item) => item.metadata?.aliquotCount ?? "—" },
      { id: "location", label: "Location", width: "minmax(140px, 0.9fr)", minWidth: 140, renderCell: (item) => item.metadata?.location || "—" },
      { id: "added", label: "Added", width: "8rem", minWidth: 96, renderCell: (item) => new Date(item.createdAt).toLocaleDateString() },
      { id: "actions", label: "Actions", width: "16rem", minWidth: 210, className: "registry-row-cell-actions", renderCell: renderRegistryActionsCell }
    ],
    Expression: [
      { id: "name", label: "Name", width: "minmax(220px, 1.55fr)", minWidth: 220, alwaysVisible: true, renderCell: renderRegistryPrimaryCell },
      { id: "expressionPlasmidRefId", label: "Plasmid", width: "minmax(170px, 0.9fr)", minWidth: 170, renderCell: (item) => formatPlasmidReferenceLabel(item.metadata?.expressionPlasmidRefId) },
      { id: "expressionStrain", label: "Expression strain", width: "minmax(150px, 0.9fr)", minWidth: 150, renderCell: (item) => item.metadata?.expressionStrain || "—" },
      { id: "virusRefId", label: "Virus used", width: "minmax(150px, 0.9fr)", minWidth: 150, renderCell: (item) => formatLinkedRegistryLabel(item.metadata?.virusRefId) },
      { id: "virusVolume", label: "Virus volume", width: "minmax(110px, 0.9fr)", minWidth: 110, renderCell: (item) => item.metadata?.virusVolume != null ? `${item.metadata.virusVolume}` : "—" },
      { id: "startDate", label: "Start date", width: "minmax(110px, 0.9fr)", minWidth: 110, renderCell: (item) => item.metadata?.startDate || "—" },
      { id: "harvestDate", label: "Harvest date", width: "minmax(120px, 0.9fr)", minWidth: 120, renderCell: (item) => item.metadata?.harvestDate || "—" },
      { id: "volumePerFlaskL", label: "Volume/flask (L)", width: "minmax(120px, 0.9fr)", minWidth: 120, renderCell: (item) => item.metadata?.volumePerFlaskL != null ? `${item.metadata.volumePerFlaskL}` : "—" },
      { id: "media", label: "Media", width: "minmax(160px, 0.9fr)", minWidth: 160, wrap: true, renderCell: (item) => item.metadata?.media || "—" },
      { id: "totalVolumeL", label: "Total volume (L)", width: "minmax(120px, 0.9fr)", minWidth: 120, renderCell: (item) => item.metadata?.totalVolumeL != null ? `${item.metadata.totalVolumeL}` : "—" },
      { id: "iptgMm", label: "[IPTG] (mM)", width: "minmax(105px, 0.9fr)", minWidth: 105, renderCell: (item) => item.metadata?.iptgMm != null ? `${item.metadata.iptgMm}` : "—" },
      { id: "odInduction", label: "OD induction", width: "minmax(105px, 0.9fr)", minWidth: 105, renderCell: (item) => item.metadata?.odInduction != null ? `${item.metadata.odInduction}` : "—" },
      { id: "temperature", label: "Temperature", width: "minmax(100px, 0.9fr)", minWidth: 100, renderCell: (item) => item.metadata?.temperature != null ? `${item.metadata.temperature}` : "—" },
      { id: "inductionTime", label: "Induction time", width: "minmax(160px, 0.9fr)", minWidth: 160, wrap: true, renderCell: (item) => item.metadata?.inductionTime || "—" },
      { id: "aliquot", label: "Aliquot", width: "minmax(120px, 0.9fr)", minWidth: 120, renderCell: (item) => item.metadata?.aliquot || "—" },
      { id: "yfpAtHarvest", label: "YFP at harvest", width: "minmax(120px, 0.9fr)", minWidth: 120, renderCell: (item) => item.metadata?.yfpAtHarvest || "—" },
      { id: "purified", label: "Purified", width: "minmax(90px, 0.9fr)", minWidth: 90, renderCell: (item) => <span className={`seq-icon ${item.metadata?.purified ? "on" : "off"}`}>{item.metadata?.purified ? "✓" : "—"}</span> },
      { id: "expressionComment", label: "Comment", width: "minmax(180px, 0.9fr)", minWidth: 180, wrap: true, renderCell: (item) => item.metadata?.expressionComment || "—" },
      { id: "location", label: "Location", width: "minmax(140px, 0.9fr)", minWidth: 140, renderCell: (item) => item.metadata?.location || "—" },
      { id: "added", label: "Added", width: "8rem", minWidth: 96, renderCell: (item) => new Date(item.createdAt).toLocaleDateString() },
      { id: "actions", label: "Actions", width: "16rem", minWidth: 210, className: "registry-row-cell-actions", renderCell: renderRegistryActionsCell }
    ],
    Primers: [
      { id: "name", label: "Name", width: "minmax(220px, 1.55fr)", minWidth: 220, alwaysVisible: true, renderCell: renderRegistryPrimaryCell },
      { id: "primerId", label: "ID", width: "minmax(120px, 0.9fr)", minWidth: 120, renderCell: (item) => item.metadata?.primerId || "—" },
      { id: "primerType", label: "Type", width: "minmax(110px, 0.9fr)", minWidth: 110, renderCell: (item) => item.metadata?.primerType || "—" },
      { id: "primerSequence", label: "Sequence", width: "minmax(220px, 1.15fr)", minWidth: 220, wrap: true, renderCell: (item) => item.metadata?.primerSequence || "—" },
      { id: "primerLength", label: "Length", width: "minmax(85px, 0.9fr)", minWidth: 85, renderCell: (item) => item.metadata?.primerLength != null ? item.metadata.primerLength : "—" },
      { id: "primerMw", label: "MW", width: "minmax(95px, 0.9fr)", minWidth: 95, renderCell: (item) => item.metadata?.primerMw != null ? item.metadata.primerMw : "—" },
      { id: "primerGcContent", label: "GC%", width: "minmax(85px, 0.9fr)", minWidth: 85, renderCell: (item) => item.metadata?.primerGcContent != null ? item.metadata.primerGcContent : "—" },
      { id: "primerTm", label: "Tm (°C)", width: "minmax(90px, 0.9fr)", minWidth: 90, renderCell: (item) => item.metadata?.primerTm != null ? item.metadata.primerTm : "—" },
      { id: "primerCompany", label: "Company", width: "minmax(120px, 0.9fr)", minWidth: 120, renderCell: (item) => item.metadata?.primerCompany || "—" },
      { id: "primerPurification", label: "Purification", width: "minmax(150px, 0.9fr)", minWidth: 150, wrap: true, renderCell: (item) => item.metadata?.primerPurification || "—" },
      { id: "primerScaleUmol", label: "Scale (µmol)", width: "minmax(110px, 0.9fr)", minWidth: 110, wrap: true, renderCell: (item) => item.metadata?.primerScaleUmol != null ? item.metadata.primerScaleUmol : "—" },
      { id: "primerYieldUg", label: "Yield (µg)", width: "minmax(100px, 0.9fr)", minWidth: 100, renderCell: (item) => item.metadata?.primerYieldUg != null ? item.metadata.primerYieldUg : "—" },
      { id: "primerYieldNmol", label: "Yield (nmol)", width: "minmax(110px, 0.9fr)", minWidth: 110, renderCell: (item) => item.metadata?.primerYieldNmol != null ? item.metadata.primerYieldNmol : "—" },
      { id: "primerConcentrationUm", label: "Conc (µM)", width: "minmax(95px, 0.9fr)", minWidth: 95, renderCell: (item) => item.metadata?.primerConcentrationUm != null ? item.metadata.primerConcentrationUm : "—" },
      { id: "primerConcentrationNgUl", label: "Conc (ng/µL)", width: "minmax(110px, 0.9fr)", minWidth: 110, renderCell: (item) => item.metadata?.primerConcentrationNgUl != null ? item.metadata.primerConcentrationNgUl : "—" },
      { id: "primerComment", label: "Comment", width: "minmax(180px, 0.9fr)", minWidth: 180, wrap: true, renderCell: (item) => item.metadata?.primerComment || "—" },
      { id: "added", label: "Added", width: "8rem", minWidth: 96, renderCell: (item) => new Date(item.createdAt).toLocaleDateString() },
      { id: "actions", label: "Actions", width: "16rem", minWidth: 210, className: "registry-row-cell-actions", renderCell: renderRegistryActionsCell }
    ],
    "Cryo-EM Grid": [
      { id: "name", label: "Name", width: "minmax(220px, 1.55fr)", minWidth: 220, alwaysVisible: true, renderCell: renderRegistryPrimaryCell },
      { id: "gridId", label: "Grid ID", width: "minmax(120px, 0.9fr)", minWidth: 120, renderCell: (item) => item.metadata?.gridId || "—" },
      { id: "gridProject", label: "Project", width: "minmax(150px, 0.9fr)", minWidth: 150, renderCell: (item) => item.metadata?.gridProject || "—" },
      { id: "gridType", label: "Type", width: "minmax(110px, 0.9fr)", minWidth: 110, renderCell: (item) => item.metadata?.gridType || "—" },
      { id: "gridMaterial", label: "Material", width: "minmax(120px, 0.9fr)", minWidth: 120, renderCell: (item) => item.metadata?.gridMaterial || "—" },
      { id: "gridMeshSize", label: "Mesh", width: "minmax(90px, 0.9fr)", minWidth: 90, renderCell: (item) => item.metadata?.gridMeshSize || "—" },
      { id: "gridHoleSize", label: "Hole", width: "minmax(90px, 0.9fr)", minWidth: 90, renderCell: (item) => item.metadata?.gridHoleSize || "—" },
      { id: "gridThickness", label: "Thickness", width: "minmax(100px, 0.9fr)", minWidth: 100, renderCell: (item) => item.metadata?.gridThickness || "—" },
      { id: "gridStatus", label: "Status", width: "minmax(100px, 0.9fr)", minWidth: 100, renderCell: (item) => item.metadata?.gridStatus || "—" },
      { id: "sampleRefId", label: "Sample", width: "minmax(160px, 0.9fr)", minWidth: 160, renderCell: (item) => formatLinkedRegistryLabel(item.metadata?.sampleRefId) },
      { id: "sampleConcentration", label: "Conc", width: "minmax(120px, 0.9fr)", minWidth: 120, renderCell: (item) => item.metadata?.sampleConcentration || "—" },
      { id: "sampleBuffer", label: "Buffer", width: "minmax(170px, 0.9fr)", minWidth: 170, wrap: true, renderCell: (item) => item.metadata?.sampleBuffer || "—" },
      { id: "appliedVolumeUl", label: "Applied vol", width: "minmax(110px, 0.9fr)", minWidth: 110, renderCell: (item) => item.metadata?.appliedVolumeUl != null ? `${item.metadata.appliedVolumeUl} uL` : "—" },
      { id: "blotTimeS", label: "Blot time", width: "minmax(100px, 0.9fr)", minWidth: 100, renderCell: (item) => item.metadata?.blotTimeS != null ? `${item.metadata.blotTimeS} s` : "—" },
      { id: "humidityPercent", label: "Humidity", width: "minmax(100px, 0.9fr)", minWidth: 100, renderCell: (item) => item.metadata?.humidityPercent != null ? `${item.metadata.humidityPercent}%` : "—" },
      { id: "temperatureC", label: "Temp", width: "minmax(90px, 0.9fr)", minWidth: 90, renderCell: (item) => item.metadata?.temperatureC != null ? `${item.metadata.temperatureC} C` : "—" },
      { id: "plungeMedium", label: "Plunge medium", width: "minmax(150px, 0.9fr)", minWidth: 150, renderCell: (item) => item.metadata?.plungeMedium || "—" },
      { id: "microscope", label: "Microscope", width: "minmax(150px, 0.9fr)", minWidth: 150, wrap: true, renderCell: (item) => item.metadata?.microscope || "—" },
      { id: "sessionId", label: "Session", width: "minmax(110px, 0.9fr)", minWidth: 110, renderCell: (item) => item.metadata?.sessionId || "—" },
      { id: "pixelSizeA", label: "Pixel size", width: "minmax(100px, 0.9fr)", minWidth: 100, renderCell: (item) => item.metadata?.pixelSizeA != null ? `${item.metadata.pixelSizeA} A` : "—" },
      { id: "doseEPerA2", label: "Dose", width: "minmax(100px, 0.9fr)", minWidth: 100, renderCell: (item) => item.metadata?.doseEPerA2 != null ? `${item.metadata.doseEPerA2} e-/A^2` : "—" },
      { id: "moviesCollected", label: "Movies", width: "minmax(95px, 0.9fr)", minWidth: 95, renderCell: (item) => item.metadata?.moviesCollected != null ? item.metadata.moviesCollected : "—" },
      { id: "iceQuality", label: "Ice quality", width: "minmax(120px, 0.9fr)", minWidth: 120, renderCell: (item) => item.metadata?.iceQuality || "—" },
      { id: "gridStorageLocation", label: "Storage", width: "minmax(150px, 0.9fr)", minWidth: 150, wrap: true, renderCell: (item) => item.metadata?.gridStorageLocation || "—" },
      { id: "added", label: "Added", width: "8rem", minWidth: 96, renderCell: (item) => new Date(item.createdAt).toLocaleDateString() },
      { id: "actions", label: "Actions", width: "16rem", minWidth: 210, className: "registry-row-cell-actions", renderCell: renderRegistryActionsCell }
    ],
    Papers: [
      { id: "name", label: "Name", width: "minmax(220px, 1.45fr)", minWidth: 220, alwaysVisible: true, renderCell: renderRegistryPrimaryCell },
      { id: "paperAuthors", label: "Authors", width: "minmax(220px, 0.95fr)", minWidth: 220, wrap: true, renderCell: (item) => item.metadata?.paperAuthors || "—" },
      { id: "paperJournal", label: "Journal", width: "minmax(140px, 0.95fr)", minWidth: 140, renderCell: (item) => item.metadata?.paperJournal || "—" },
      { id: "paperYear", label: "Year", width: "minmax(80px, 0.95fr)", minWidth: 80, renderCell: (item) => item.metadata?.paperYear ?? "—" },
      { id: "paperDoi", label: "DOI", width: "minmax(180px, 0.95fr)", minWidth: 180, wrap: true, renderCell: (item) => item.metadata?.paperDoi || "—" },
      { id: "paperUrl", label: "Paper URL", width: "minmax(220px, 0.95fr)", minWidth: 220, wrap: true, renderCell: (item) => item.metadata?.paperUrl || "—" },
      { id: "paperPdfUrl", label: "PDF", width: "minmax(180px, 0.95fr)", minWidth: 180, wrap: true, renderCell: (item) => item.metadata?.paperPdfUrl || "—" },
      { id: "added", label: "Added", width: "8rem", minWidth: 96, renderCell: (item) => new Date(item.createdAt).toLocaleDateString() },
      { id: "actions", label: "Actions", width: "16rem", minWidth: 210, className: "registry-row-cell-actions", renderCell: renderRegistryActionsCell }
    ]
  };

  const splitViewPriorityColumnIdsByTab: Record<string, string[]> = {
    All: ["kind", "description"],
    Protein: ["proteinChains"],
    Plasmid: ["plasmidId", "insert", "backbone", "resistance", "status"],
    "Protein preparation": ["proteinRefId", "plasmidRefId", "complexMembers", "concentrationMgMl", "storageBuffer", "location"],
    Expression: ["expressionPlasmidRefId", "expressionStrain", "startDate", "harvestDate", "location"],
    Primers: ["primerId", "primerType", "primerSequence", "primerTm", "primerGcContent"],
    "Cryo-EM Grid": ["gridId", "sampleRefId", "gridStatus", "microscope", "sessionId"],
    Papers: ["paperAuthors", "paperJournal", "paperYear", "paperDoi", "paperUrl"]
  };

  const activeRegistryTableKey = activeTab || "All";
  const activeRegistryTableColumns = registryTableColumnsByTab[activeRegistryTableKey] ?? registryTableColumnsByTab.All;
  const normalizeActiveRegistryTablePreference = (preference?: RegistryTableColumnPreference | null): RegistryTableColumnPreference => {
    const validIds = activeRegistryTableColumns.map((column) => column.id);
    const requiredIds = new Set(activeRegistryTableColumns.filter((column) => column.alwaysVisible).map((column) => column.id));
    const order = (preference?.order ?? []).filter((columnId) => validIds.includes(columnId));
    activeRegistryTableColumns.forEach((column) => {
      if (!order.includes(column.id)) {
        order.push(column.id);
      }
    });
    const hidden = Array.from(
      new Set((preference?.hidden ?? []).filter((columnId) => validIds.includes(columnId) && !requiredIds.has(columnId)))
    );
    const widths = Object.fromEntries(
      Object.entries(preference?.widths ?? {}).filter(
        ([columnId, width]) => validIds.includes(columnId) && Number.isFinite(width) && width >= 40 && width <= 2000
      )
    );
    return { order, hidden, widths };
  };
  const normalizedActiveRegistryTablePreference = normalizeActiveRegistryTablePreference(
    registryTablePreferences[activeRegistryTableKey] ?? DEFAULT_REGISTRY_TABLE_COLUMN_PREFERENCE
  );
  const activeRegistryTableColumnsById = new Map(activeRegistryTableColumns.map((column) => [column.id, column] as const));
  const orderedRegistryTableColumns = normalizedActiveRegistryTablePreference.order
    .map((columnId) => activeRegistryTableColumnsById.get(columnId))
    .filter((column): column is RegistryTableColumnDef => column != null);
  const hiddenRegistryTableColumns = new Set(normalizedActiveRegistryTablePreference.hidden);
  const visibleOrderedRegistryTableColumns = orderedRegistryTableColumns.filter(
    (column) => column.alwaysVisible || !hiddenRegistryTableColumns.has(column.id)
  );
  const splitViewPriorityColumns = (splitViewPriorityColumnIdsByTab[activeRegistryTableKey] ?? splitViewPriorityColumnIdsByTab.All)
    .map((columnId) => visibleOrderedRegistryTableColumns.find((column) => column.id === columnId) ?? null)
    .filter((column): column is RegistryTableColumnDef => column != null);
  const splitViewTailColumns = ["added", "actions"]
    .map((columnId) => visibleOrderedRegistryTableColumns.find((column) => column.id === columnId) ?? null)
    .filter((column): column is RegistryTableColumnDef => column != null);
  const splitViewRequiredColumns = visibleOrderedRegistryTableColumns.filter((column) => column.alwaysVisible);
  const splitViewMetadataCandidates = visibleOrderedRegistryTableColumns.filter(
    (column) =>
      !column.alwaysVisible &&
      !splitViewTailColumns.some((tailColumn) => tailColumn.id === column.id)
  );
  const splitViewOrderedMetadataColumns = [
    ...splitViewPriorityColumns.filter((column) =>
      splitViewMetadataCandidates.some((candidate) => candidate.id === column.id)
    ),
    ...splitViewMetadataCandidates.filter(
      (column) => !splitViewPriorityColumns.some((priorityColumn) => priorityColumn.id === column.id)
    )
  ];
  const splitViewVisibleRegistryTableColumns =
    viewerMode === "split"
      ? [
          ...splitViewRequiredColumns,
          ...splitViewOrderedMetadataColumns.slice(0, 5),
          ...splitViewTailColumns.filter(
            (column) =>
              !column.alwaysVisible &&
              !splitViewOrderedMetadataColumns.some((metadataColumn) => metadataColumn.id === column.id)
          )
        ]
      : [];
  const visibleRegistryTableColumns =
    viewerMode === "split"
      ? splitViewVisibleRegistryTableColumns
      : visibleOrderedRegistryTableColumns;
  const lastVisibleRegistryTableColumnId = visibleRegistryTableColumns[visibleRegistryTableColumns.length - 1]?.id ?? null;
  const visibleRegistryTableColumnWidthMap = normalizedActiveRegistryTablePreference.widths ?? {};
  const activeSidebarFilterCount = viewerMode === "split" ? 0 : 1;
  const activeSidebarSortCount = (!showMineOnly ? 1 : 0) + (showAttachmentsOnly ? 1 : 0);
  const registryTableStyle =
    viewerMode !== "hierarchy"
      ? ({
          ["--registry-grid-columns" as string]: visibleRegistryTableColumns
            .map((column) => {
              const widthOverride = visibleRegistryTableColumnWidthMap[column.id];
              const baseWidth =
                Number.isFinite(widthOverride) && widthOverride >= getRegistryTableColumnResizeMinWidth(column)
                  ? Math.round(widthOverride)
                  : column.minWidth;
              return `minmax(0, ${Math.max(0.7, baseWidth / 120).toFixed(3)}fr)`;
            })
            .join(" ")
        } as React.CSSProperties)
      : undefined;

  const updateActiveRegistryTablePreference = (
    updater: (preference: RegistryTableColumnPreference) => RegistryTableColumnPreference
  ) => {
    setRegistryTablePreferences((previous) => {
      const current = normalizeActiveRegistryTablePreference(previous[activeRegistryTableKey] ?? DEFAULT_REGISTRY_TABLE_COLUMN_PREFERENCE);
      const next = normalizeActiveRegistryTablePreference(updater(current));
      const defaultOrder = activeRegistryTableColumns.map((column) => column.id);
      const isDefault =
        next.hidden.length === 0 &&
        Object.keys(next.widths).length === 0 &&
        arraysEqual(next.order, defaultOrder);
      if (isDefault) {
        if (!(activeRegistryTableKey in previous)) return previous;
        const { [activeRegistryTableKey]: _removed, ...rest } = previous;
        return rest;
      }
      if (
        arraysEqual(current.order, next.order) &&
        arraysEqual(current.hidden, next.hidden) &&
        JSON.stringify(current.widths) === JSON.stringify(next.widths)
      ) {
        return previous;
      }
      return {
        ...previous,
        [activeRegistryTableKey]: next
      };
    });
  };

  const toggleRegistryTableColumn = (columnId: string) => {
    const column = activeRegistryTableColumnsById.get(columnId);
    if (!column || column.alwaysVisible) return;
    updateActiveRegistryTablePreference((current) => ({
      ...current,
      hidden: current.hidden.includes(columnId)
        ? current.hidden.filter((entry) => entry !== columnId)
        : [...current.hidden, columnId]
    }));
  };

  const moveRegistryTableColumn = (columnId: string, direction: -1 | 1) => {
    updateActiveRegistryTablePreference((current) => {
      const index = current.order.indexOf(columnId);
      const nextIndex = index + direction;
      if (index === -1 || nextIndex < 0 || nextIndex >= current.order.length) return current;
      const nextOrder = [...current.order];
      const [moved] = nextOrder.splice(index, 1);
      nextOrder.splice(nextIndex, 0, moved);
      return { ...current, order: nextOrder };
    });
  };

  const resetRegistryTableColumns = () => {
    setRegistryTablePreferences((previous) => {
      if (!(activeRegistryTableKey in previous)) return previous;
      const { [activeRegistryTableKey]: _removed, ...rest } = previous;
      return rest;
    });
  };

  const handleRegistryTableColumnResizeStart =
    (columnId: string) => (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      const column = activeRegistryTableColumnsById.get(columnId);
      if (!column) return;
      const resizeMinWidth = getRegistryTableColumnResizeMinWidth(column);
      const headerCell = event.currentTarget.parentElement;
      const startWidth = headerCell?.getBoundingClientRect().width ?? visibleRegistryTableColumnWidthMap[columnId] ?? column.minWidth;
      tableColumnResizeStateRef.current = {
        pointerId: event.pointerId,
        columnId,
        startX: event.clientX,
        startWidth: Math.max(resizeMinWidth, Math.round(startWidth))
      };
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
      event.preventDefault();
      event.stopPropagation();
    };

  const resetRegistryTableColumnWidth = (columnId: string) => {
    updateActiveRegistryTablePreference((current) => {
      if (!(columnId in current.widths)) return current;
      const { [columnId]: _removed, ...restWidths } = current.widths;
      return { ...current, widths: restWidths };
    });
  };

  useEffect(() => {
    const clearResizeStyles = () => {
      document.body.style.removeProperty("cursor");
      document.body.style.removeProperty("user-select");
    };

    const handlePointerMove = (event: PointerEvent) => {
      const resizeState = tableColumnResizeStateRef.current;
      if (!resizeState) return;
      const column = activeRegistryTableColumnsById.get(resizeState.columnId);
      if (!column) return;
      const nextWidth = Math.max(
        getRegistryTableColumnResizeMinWidth(column),
        Math.round(resizeState.startWidth + (event.clientX - resizeState.startX))
      );
      updateActiveRegistryTablePreference((current) => ({
        ...current,
        widths: {
          ...current.widths,
          [resizeState.columnId]: nextWidth
        }
      }));
    };

    const handlePointerUp = (event: PointerEvent) => {
      if (tableColumnResizeStateRef.current && event.pointerId !== tableColumnResizeStateRef.current.pointerId) return;
      if (!tableColumnResizeStateRef.current) return;
      tableColumnResizeStateRef.current = null;
      clearResizeStyles();
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
      clearResizeStyles();
    };
  }, [activeRegistryTableColumnsById]);

  const allItemsTotal = useMemo(
    () => {
      const counted = Object.values(kindCounts).reduce((sum, count) => sum + count, 0);
      return counted > 0 ? counted : total;
    },
    [kindCounts, total]
  );
  const sidebarRef = useRef<HTMLElement | null>(null);
  const filterButtonRef = useRef<HTMLButtonElement | null>(null);
  const sortButtonRef = useRef<HTMLButtonElement | null>(null);
  const {
    sidebarCollapsed,
    layoutStyle,
    resizerTitle,
    handleResizePointerDown,
    toggleSidebarCollapsed
  } = useLocalWorkspaceSidebar({
    storageKey: "labbook.registrySidebar",
    defaultWidth: 280,
    minWidth: 200,
    maxWidth: 380
  });
  const sidebarToolbarCompact = useSidebarWidthCompact(sidebarRef, 338);
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const registrySidebarBounds = sidebarRef.current?.getBoundingClientRect() ?? null;
  const filterMenuPosition = filterMenuOpen
    ? getRegistrySidebarMenuPosition(
        filterButtonRef.current,
        REGISTRY_FILTER_MENU_WIDTH,
        REGISTRY_FILTER_MENU_ESTIMATED_HEIGHT,
        registrySidebarBounds
      )
    : null;
  const sortMenuPosition = sortMenuOpen
    ? getRegistrySidebarMenuPosition(
        sortButtonRef.current,
        REGISTRY_SORT_MENU_WIDTH,
        REGISTRY_SORT_MENU_ESTIMATED_HEIGHT,
        registrySidebarBounds
      )
    : null;

  useEffect(() => {
    const closeMenus = () => {
      setFilterMenuOpen(false);
      setSortMenuOpen(false);
    };
    const handlePointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (sidebarRef.current?.contains(event.target)) return;
      closeMenus();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      closeMenus();
    };
    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  return (
    <div
      className={`registry-layout local-workspace-layout${sidebarCollapsed ? " sidebar-collapsed" : ""}`}
      style={layoutStyle}
    >
      {/* Kind filter sidebar */}
      <aside ref={sidebarRef} className="sidebar workspace-sidebar-shell registry-sidebar local-workspace-sidebar">
        <div className="sidebar-header minimal">
          <div className="sidebar-heading">
            <h2>Registry</h2>
          </div>
        </div>
        <div className="sidebar-toolbar">
          <label className="sidebar-search-input">
            <Search size={14} />
            <input
              type="search"
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              placeholder="Search registry"
            />
          </label>
          <div className="sidebar-toolbar-actions">
            <button
              className="sidebar-toolbar-button"
              type="button"
              onClick={handleOpenNewEntry}
              aria-label="Create registry entry"
            >
              <Plus size={14} />
              {!sidebarToolbarCompact ? <span className="sidebar-toolbar-label">New entry</span> : null}
            </button>
            <button
              ref={filterButtonRef}
              className={`sidebar-toolbar-button${filterMenuOpen ? " active" : ""}${activeSidebarFilterCount > 0 ? " has-badge" : ""}`}
              type="button"
              aria-label="Filter registry view"
              title="Filter registry view"
              onClick={(event) => {
                event.stopPropagation();
                setSortMenuOpen(false);
                setFilterMenuOpen((current) => !current);
              }}
            >
              <SlidersHorizontal size={14} />
              {!sidebarToolbarCompact ? <span className="sidebar-toolbar-label">Filter</span> : null}
              {activeSidebarFilterCount > 0 ? <span className="sidebar-toolbar-badge">{activeSidebarFilterCount}</span> : null}
            </button>
            <button
              ref={sortButtonRef}
              className={`sidebar-toolbar-button${sortMenuOpen ? " active" : ""}${activeSidebarSortCount > 0 ? " has-badge" : ""}`}
              type="button"
              aria-label="Sort registry entries"
              title="Sort registry entries"
              onClick={(event) => {
                event.stopPropagation();
                setFilterMenuOpen(false);
                setSortMenuOpen((current) => !current);
              }}
            >
              <ArrowUpDown size={14} />
              {!sidebarToolbarCompact ? <span className="sidebar-toolbar-label">Sort</span> : null}
              {activeSidebarSortCount > 0 ? <span className="sidebar-toolbar-badge">{activeSidebarSortCount}</span> : null}
            </button>
          </div>
        </div>
        {filterMenuOpen ? (
          <div
            className="context-menu sidebar-control-menu sidebar-filter-menu sidebar-menu-surface !rounded-xl !border !p-2 !backdrop-blur-none"
            style={
              filterMenuPosition
                ? { left: filterMenuPosition.left, top: filterMenuPosition.top }
                : { left: registrySidebarBounds?.left ?? 0, top: registrySidebarBounds?.top ?? 0 }
            }
            onClick={(event) => event.stopPropagation()}
          >
            <div className="sidebar-menu-header !grid !gap-1 !border-b !px-2 !pb-2 !pt-1 text-[10px] uppercase tracking-[0.12em]">
              <span>Filter</span>
              <strong>
                {viewerMode === "split"
                  ? "Split view"
                  : viewerMode === "table"
                    ? "Table only"
                    : "Hierarchy only"}
              </strong>
            </div>
            <div className="sidebar-control-section gap-2">
              <div className="sidebar-control-section-header">
                <span>Layout</span>
              </div>
              <div className="sidebar-option-list gap-2">
                {([
                  { value: "split", label: "Split view" },
                  { value: "table", label: "Table only" },
                  { value: "hierarchy", label: "Hierarchy only" }
                ] as const).map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={`sidebar-menu-item !grid !w-full !grid-cols-[minmax(0,1fr)_auto] !items-center !gap-2 !rounded-lg !border !border-transparent !bg-transparent !px-2 !py-1.5 !text-left !text-[12px]${
                      viewerMode === option.value ? " sidebar-menu-item-active" : ""
                    }`}
                    onClick={() => {
                      setViewerMode(option.value);
                      setFilterMenuOpen(false);
                    }}
                  >
                    <span>{option.label}</span>
                    {viewerMode === option.value ? <Check size={14} /> : null}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : null}
        {sortMenuOpen ? (
          <div
            className="context-menu sidebar-control-menu sidebar-menu-surface !rounded-xl !border !p-2 !backdrop-blur-none"
            style={
              sortMenuPosition
                ? { left: sortMenuPosition.left, top: sortMenuPosition.top }
                : { left: registrySidebarBounds?.left ?? 0, top: registrySidebarBounds?.top ?? 0 }
            }
            onClick={(event) => event.stopPropagation()}
          >
            <div className="sidebar-menu-header !grid !gap-1 !border-b !px-2 !pb-2 !pt-1 text-[10px] uppercase tracking-[0.12em]">
              <span>Sort</span>
              <strong>
                {sortMode === "newest"
                  ? "Newest"
                  : sortMode === "oldest"
                    ? "Oldest"
                    : sortMode === "name-asc"
                      ? "Name A-Z"
                      : "Name Z-A"}
              </strong>
            </div>
            <div className="sidebar-control-section gap-2">
              <div className="sidebar-control-section-header">
                <span>Order</span>
              </div>
              <div className="sidebar-option-list gap-2">
                {([
                  { value: "newest", label: "Newest" },
                  { value: "oldest", label: "Oldest" },
                  { value: "name-asc", label: "Name A-Z" },
                  { value: "name-desc", label: "Name Z-A" }
                ] as const).map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={`sidebar-menu-item !grid !w-full !grid-cols-[minmax(0,1fr)_auto] !items-center !gap-2 !rounded-lg !border !border-transparent !bg-transparent !px-2 !py-1.5 !text-left !text-[12px]${
                      sortMode === option.value ? " sidebar-menu-item-active" : ""
                    }`}
                    onClick={() => setSortMode(option.value)}
                  >
                    <span>{option.label}</span>
                    {sortMode === option.value ? <Check size={14} /> : null}
                  </button>
                ))}
              </div>
            </div>
            <div className="sidebar-control-section gap-2">
              <div className="sidebar-control-section-header">
                <span>Scope</span>
              </div>
              <div className="sidebar-option-list gap-2">
                {([
                  { value: true, label: "Only my entries" },
                  { value: false, label: "All entries" }
                ] as const).map((option) => (
                  <button
                    key={`scope-${String(option.value)}`}
                    type="button"
                    className={`sidebar-menu-item !grid !w-full !grid-cols-[minmax(0,1fr)_auto] !items-center !gap-2 !rounded-lg !border !border-transparent !bg-transparent !px-2 !py-1.5 !text-left !text-[12px]${
                      showMineOnly === option.value ? " sidebar-menu-item-active" : ""
                    }`}
                    onClick={() => onShowMineOnlyChange(option.value)}
                  >
                    <span>{option.label}</span>
                    {showMineOnly === option.value ? <Check size={14} /> : null}
                  </button>
                ))}
                <button
                  type="button"
                  className={`sidebar-menu-item !grid !w-full !grid-cols-[minmax(0,1fr)_auto] !items-center !gap-2 !rounded-lg !border !border-transparent !bg-transparent !px-2 !py-1.5 !text-left !text-[12px]${
                    showAttachmentsOnly ? " sidebar-menu-item-active" : ""
                  }`}
                  onClick={() => onShowAttachmentsOnlyChange(!showAttachmentsOnly)}
                >
                  <span>Attachments only</span>
                  {showAttachmentsOnly ? <Check size={14} /> : null}
                </button>
              </div>
            </div>
          </div>
        ) : null}
        <div className="workspace-sidebar-content">
          <div className="sidebar-list tree registry-sidebar-filters">
            <div className="sidebar-section">
              <div className="sidebar-section-header">
                <span>Entry types</span>
              </div>
              <button
                className={`entry-row registry-sidebar-tab${activeTab === "All" ? " active" : ""}`}
                type="button"
                onClick={() => onTabChange("All")}
              >
                <span className="registry-sidebar-label">
                  <span className="registry-kind-dot" style={{ background: "var(--accent)" }} />
                  <span className="entry-title">All Items</span>
                </span>
                <span className="folder-count registry-sidebar-count">{allItemsTotal}</span>
              </button>
              {kinds.map((kind) => (
                <button
                  key={kind}
                  className={`entry-row registry-sidebar-tab${activeTab === kind ? " active" : ""}`}
                  type="button"
                  onClick={() => onTabChange(kind)}
                >
                  <span className="registry-sidebar-label">
                    <KindDot kind={kind} />
                    <span className="entry-title">{displayRegistryKindLabel(kind)}</span>
                  </span>
                  <span className="folder-count registry-sidebar-count">{kindCounts[kind] ?? 0}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
        <WorkspaceSidebarChatAction compact={sidebarToolbarCompact} onOpen={onOpenChat} />
      </aside>

      <button
        className="local-workspace-resizer"
        type="button"
        aria-label="Resize registry sidebar"
        title={resizerTitle}
        onPointerDown={handleResizePointerDown}
        onDoubleClick={toggleSidebarCollapsed}
      />

      {/* Main registry content */}
      <aside className="registry local-workspace-main">
      <div className="registry-viewer">
        <div
          ref={splitContainerRef}
          className={`registry-mode-content ${viewerMode === "split" ? "split" : ""} ${isSplitResizing ? "is-resizing" : ""}`}
          style={splitModeStyle}
        >
          <div className="registry-mode-panel table-panel">
            {viewerMode !== "hierarchy" ? (
              <>
                {columnEditorOpen ? (
                  <section ref={columnEditorPopupRef} className="registry-column-editor registry-column-editor-popover">
                    <div className="registry-column-editor-header">
                      <div>
                        <h4>{activeRegistryTableKey} columns</h4>
                        <p>
                          {viewerMode === "split"
                            ? "Split view shows up to 5 metadata columns for readability. Reorder or hide fields to control which ones appear."
                            : "Reorder columns for your own view, hide columns, and drag the table header dividers to resize widths."}
                        </p>
                      </div>
                      <div className="registry-column-editor-actions">
                        <button
                          className="ghost small"
                          type="button"
                          onClick={() =>
                            updateActiveRegistryTablePreference((current) => ({ ...current, hidden: [] }))
                          }
                          disabled={normalizedActiveRegistryTablePreference.hidden.length === 0}
                        >
                          Show all
                        </button>
                        <button
                          className="ghost small"
                          type="button"
                          onClick={resetRegistryTableColumns}
                          disabled={
                            normalizedActiveRegistryTablePreference.hidden.length === 0 &&
                            Object.keys(normalizedActiveRegistryTablePreference.widths).length === 0 &&
                            arraysEqual(
                              normalizedActiveRegistryTablePreference.order,
                              activeRegistryTableColumns.map((column) => column.id)
                            )
                          }
                        >
                          Reset
                        </button>
                      </div>
                    </div>
                    <div className="registry-column-editor-list">
                      {orderedRegistryTableColumns.map((column, index) => {
                        const isVisible = column.alwaysVisible || !hiddenRegistryTableColumns.has(column.id);
                        return (
                          <div key={`column-editor-${column.id}`} className="registry-column-editor-row">
                            <label className="registry-column-editor-toggle">
                              <input
                                type="checkbox"
                                checked={isVisible}
                                disabled={column.alwaysVisible}
                                onChange={() => toggleRegistryTableColumn(column.id)}
                              />
                              <span>
                                {column.label}
                                {column.alwaysVisible ? " (required)" : ""}
                              </span>
                            </label>
                            <div className="registry-column-editor-row-actions">
                              <button
                                className="ghost small"
                                type="button"
                                onClick={() => moveRegistryTableColumn(column.id, -1)}
                                disabled={index === 0}
                              >
                                Up
                              </button>
                              <button
                                className="ghost small"
                                type="button"
                                onClick={() => moveRegistryTableColumn(column.id, 1)}
                                disabled={index === orderedRegistryTableColumns.length - 1}
                              >
                                Down
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ) : null}
                {sortedViewerItems.length === 0 ? (
                  <div className="empty">No assets match your search.</div>
                ) : (
                  <div className="registry-table-scroll">
                    <div className="registry-table" style={registryTableStyle}>
                      <div className="registry-row registry-head">
                        {visibleRegistryTableColumns.map((column) => (
                          <div
                            key={`registry-head-${column.id}`}
                            className={`registry-row-cell registry-row-head-cell ${column.wrap ? "wrap" : ""} ${column.className ?? ""}`}
                          >
                            <span className="registry-head-label">{column.label}</span>
                            {column.id === lastVisibleRegistryTableColumnId ? (
                              <button
                                ref={column.id === lastVisibleRegistryTableColumnId ? columnEditorButtonRef : undefined}
                                className={`ghost registry-columns-header-button${columnEditorOpen ? " active" : ""}`}
                                type="button"
                                aria-label={`Toggle columns editor (${visibleRegistryTableColumns.length}/${orderedRegistryTableColumns.length})`}
                                title={`Columns (${visibleRegistryTableColumns.length}/${orderedRegistryTableColumns.length})`}
                                onClick={(event) => {
                                  event.preventDefault();
                                  event.stopPropagation();
                                  setColumnEditorOpen((current) => !current);
                                }}
                              >
                                <Columns3 size={14} />
                              </button>
                            ) : null}
                            <div
                              className="registry-column-resizer"
                              role="separator"
                              aria-label={`Resize ${column.label} column`}
                              aria-orientation="vertical"
                              onDoubleClick={(event) => {
                                event.preventDefault();
                                event.stopPropagation();
                                resetRegistryTableColumnWidth(column.id);
                              }}
                              onPointerDown={handleRegistryTableColumnResizeStart(column.id)}
                            />
                          </div>
                        ))}
                      </div>
                      {sortedViewerItems.map((item) => (
                        <div
                          key={item.id}
                          id={`registry-${item.id}`}
                          className={`registry-row registry-row-item ${selectedRegistryId === item.id ? "selected" : ""}`}
                          role="button"
                          tabIndex={0}
                          onClick={() => setSelectedRegistryId(item.id)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              setSelectedRegistryId(item.id);
                            }
                          }}
                        >
                          {visibleRegistryTableColumns.map((column) => (
                            <div
                              key={`registry-cell-${item.id}-${column.id}`}
                              className={
                                column.id === "name"
                                  ? "registry-row-primary"
                                  : `registry-row-cell ${column.wrap ? "wrap" : ""} ${column.className ?? ""}`.trim()
                              }
                            >
                              {column.renderCell(item)}
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : null}
          </div>
          {viewerMode === "split" ? (
            <div
              className="registry-split-resizer"
              role="separator"
              aria-label="Resize registry split view"
              aria-orientation="vertical"
              onPointerDown={handleSplitResizeStart}
            />
          ) : null}
          <div className="registry-mode-panel hierarchy-panel">
            {viewerMode !== "table" ? (
              <div className="registry-tree-panel">
                {viewerMode === "split" ? (
                  <section className="registry-metadata-summary-card">
                    <div className="registry-metadata-summary-header">
                      <button
                        type="button"
                        className="registry-section-toggle"
                        aria-expanded={metadataSummaryOpen}
                        onClick={() => setMetadataSummaryOpen((current) => !current)}
                      >
                        <ChevronDown size={16} className={metadataSummaryOpen ? "" : "collapsed"} />
                        <div>
                        <h4>Entry metadata summary</h4>
                        {selectedHierarchyItem ? (
                          <span>
                            {selectedHierarchyItem.name} • {selectedHierarchyItem.kind} #{selectedHierarchyItem.id}
                          </span>
                        ) : null}
                        </div>
                      </button>
                    </div>
                    {!metadataSummaryOpen ? null : !selectedHierarchyItem ? (
                      <div className="empty">Click an entry in the registry table to preview metadata summary.</div>
                    ) : selectedMetadataSummary.length === 0 ? (
                      <div className="empty">No metadata fields are populated for this entry yet.</div>
                    ) : (
                      <div className="registry-metadata-summary-grid">
                        {selectedMetadataSummary.slice(0, 6).map((field) => (
                          <div
                            key={`summary-${field.id}`}
                            className="registry-metadata-summary-chip"
                            title={`${field.label}: ${field.value}`}
                          >
                            <span>{field.label}</span>
                            <div className="registry-metadata-summary-value-row">
                              <input
                                className="registry-metadata-summary-input"
                                defaultValue={field.value}
                                key={`${selectedHierarchyItem!.id}-${field.id}-${field.value}`}
                                onBlur={(event) => {
                                  const next = event.target.value.trim();
                                  if (next === field.value) return;
                                  const item = selectedHierarchyItem!;
                                  const prevMeta = (item.metadata ?? {}) as Record<string, unknown>;
                                  void onUpdate(item.id, {
                                    name: item.name,
                                    kind: item.kind,
                                    metadata: { ...prevMeta, [field.id]: next }
                                  });
                                }}
                                onKeyDown={(event) => {
                                  if (event.key === "Enter") (event.target as HTMLInputElement).blur();
                                }}
                              />
                              <button
                                type="button"
                                className="registry-metadata-copy-btn"
                                title="Copy value"
                                onClick={() => void navigator.clipboard.writeText(field.value)}
                              >
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                ) : null}
                {canRenderPlasmidMapCard ? (
                  <div className="registry-plasmid-map-card">
                    <div className="registry-plasmid-map-header">
                      <button
                        type="button"
                        className="registry-section-toggle"
                        aria-expanded={plasmidMapOpen}
                        onClick={() => setPlasmidMapOpen((current) => !current)}
                      >
                        <ChevronDown size={16} className={plasmidMapOpen ? "" : "collapsed"} />
                        <h4>Plasmid map</h4>
                      </button>
                      {selectedHierarchyItem && isPrimerKind(selectedHierarchyItem.kind) && selectedPrimerChildPlasmidOptions.length > 1 ? (
                        <label className="select-field registry-plasmid-target-select">
                          <span className="select-label">Attached plasmid</span>
                          <select
                            value={selectedPrimerMapPlasmidId != null ? String(selectedPrimerMapPlasmidId) : ""}
                            onChange={(event) => {
                              const parsed = Number.parseInt(event.target.value, 10);
                              setSelectedPrimerMapPlasmidId(Number.isInteger(parsed) && parsed > 0 ? parsed : null);
                            }}
                          >
                            {selectedPrimerChildPlasmidOptions.map((option) => (
                              <option key={option.id} value={option.id}>
                                {option.name} #{option.id}
                              </option>
                            ))}
                          </select>
                        </label>
                      ) : null}
                      {isAdmin && selectedHierarchyItem && isPlasmidKind(selectedHierarchyItem.kind) ? (
                        <button
                          type="button"
                          className="ghost small"
                          onClick={() =>
                            onOpenSequenceWorkspace?.({
                              id: selectedHierarchyItem.id,
                              name: selectedHierarchyItem.name,
                              kind: selectedHierarchyItem.kind,
                            })
                          }
                        >
                          Open in Sequence Workspace
                        </button>
                      ) : null}
                    </div>
                    {!plasmidMapOpen ? null : selectedHierarchyItem && isPrimerKind(selectedHierarchyItem.kind) ? (
                      <div className="registry-plasmid-map-linked-primers">
                        {plasmidMapTargetItem
                          ? `Attached plasmid: ${plasmidMapTargetItem.name} (#${plasmidMapTargetItem.id})`
                          : "No attached plasmid linked to this oligo yet."}
                      </div>
                    ) : null}
                    {plasmidMapOpen && isPrimerSequenceFocusMode && selectedFocusedPrimerLocationsLabel ? (
                      <div className="registry-plasmid-map-linked-primers">{selectedFocusedPrimerLocationsLabel}</div>
                    ) : null}
                    {plasmidMapOpen && !isPrimerSequenceFocusMode && selectedLinkedPrimerParents.length > 0 ? (
                      <div className="registry-plasmid-map-linked-primers">
                        Linked oligos: {selectedLinkedPrimerAnnotations.length} mapped annotation
                        {selectedLinkedPrimerAnnotations.length === 1 ? "" : "s"} from {selectedLinkedPrimerParents.length} parent
                        {selectedLinkedPrimerParents.length === 1 ? "" : "s"}.
                      </div>
                    ) : null}
                    {!plasmidMapOpen ? null : !plasmidMapTargetItem ? (
                      <div className="empty">No attached plasmid linked to this oligo yet.</div>
                    ) : selectedRegistryAttachmentsLoading || selectedPlasmidMapLoading ? (
                      <div className="empty">Loading plasmid map...</div>
                    ) : selectedPlasmidMapError ? (
                      <div className="status">{selectedPlasmidMapError}</div>
                    ) : selectedPlasmidMap ? (
                      <>
                        {!isPrimerSequenceFocusMode ? (
                          <div
                            className="registry-plasmid-map-viewer"
                            onMouseMove={handlePlasmidMapMouseMove}
                            onMouseLeave={handlePlasmidMapMouseLeave}
                          >
                            <SeqViz
                              name=""
                              seq={selectedPlasmidMap.seq}
                              annotations={selectedPlasmidCircularAnnotations}
                              viewer="circular"
                              showComplement={false}
                              showIndex={true}
                              style={{ width: "100%", height: "480px" }}
                            />
                            {plasmidMapTooltip ? (
                              <div
                                ref={plasmidMapTooltipRef}
                                className="registry-plasmid-map-tooltip"
                                style={{ left: `${plasmidMapTooltip.x}px`, top: `${plasmidMapTooltip.y}px` }}
                              >
                                <strong>{plasmidMapTooltip.annotation.name || "Feature"}</strong>
                                {isPrimerAnnotationType(plasmidMapTooltip.annotation.type, plasmidMapTooltip.annotation.name) ? (
                                  <>
                                    <span>
                                      {`Primer (${getDirectionLabel(plasmidMapTooltip.annotation.direction)})`}
                                      {plasmidMapTooltipLinkedPrimerMeta
                                        ? ` • linked #${plasmidMapTooltipLinkedPrimerMeta.sourceItemId}`
                                        : ""}
                                    </span>
                                    {plasmidMapTooltip.annotation.primerSequence
                                      ? renderPrimerSequenceWithBaseColors(plasmidMapTooltip.annotation.primerSequence)
                                      : "Sequence unavailable"}
                                    {(() => {
                                      const stats =
                                        plasmidMapTooltipLinkedPrimerMeta?.stats ??
                                        computePrimerStatsFromSequence(plasmidMapTooltip.annotation.primerSequence);
                                      if (!stats) return null;
                                      return (
                                        <span className="registry-plasmid-map-tooltip-stats">
                                          {`${stats.primerLength} bp • GC ${formatPrimerStat(stats.primerGcContent, 2)}% • Tm ${formatPrimerStat(stats.primerTm, 2)}°C • MW ${formatPrimerStat(stats.primerMw, 2)} Da`}
                                        </span>
                                      );
                                    })()}
                                  </>
                                ) : (
                                  <span>
                                    {plasmidMapTooltip.annotation.type || "feature"} • {getDirectionLabel(plasmidMapTooltip.annotation.direction)}
                                  </span>
                                )}
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                        {isPrimerSequenceFocusMode ? (
                          <div className="registry-plasmid-sequence-viewer" onClick={handlePlasmidSequenceViewerClick}>
                            <SeqViz
                              name={selectedPlasmidMap.name || plasmidMapTargetItem.name}
                              seq={selectedPlasmidMap.seq}
                              annotations={selectedPlasmidDisplayAnnotations}
                              primers={selectedPlasmidLinearPrimers}
                              selection={selectedPrimerFocusSelection}
                              viewer="linear"
                              showComplement={true}
                              showIndex={true}
                              zoom={{ linear: 80 }}
                              style={{ width: "100%", height: "210px" }}
                            />
                          </div>
                        ) : null}
                        {isPrimerSequenceFocusMode ? (
                          selectedLinearPrimerTooltipAnnotation ? (
                            <div className="registry-plasmid-linear-primer-tooltip">
                              <strong>{selectedLinearPrimerTooltipAnnotation.name || "Primer"}</strong>
                              <span>
                                {`Primer (${getDirectionLabel(selectedLinearPrimerTooltipAnnotation.direction)}) • ${selectedLinearPrimerTooltipAnnotation.start + 1}-${selectedLinearPrimerTooltipAnnotation.end}`}
                                {selectedLinearPrimerTooltipLinkedMeta
                                  ? ` • linked #${selectedLinearPrimerTooltipLinkedMeta.sourceItemId}`
                                  : ""}
                              </span>
                              {selectedLinearPrimerTooltipAnnotation.primerSequence
                                ? renderPrimerSequenceWithBaseColors(selectedLinearPrimerTooltipAnnotation.primerSequence)
                                : "Sequence unavailable"}
                              {selectedLinearPrimerTooltipStats ? (
                                <span className="registry-plasmid-map-tooltip-stats">
                                  {`${selectedLinearPrimerTooltipStats.primerLength} bp • GC ${formatPrimerStat(selectedLinearPrimerTooltipStats.primerGcContent, 2)}% • Tm ${formatPrimerStat(selectedLinearPrimerTooltipStats.primerTm, 2)}°C • MW ${formatPrimerStat(selectedLinearPrimerTooltipStats.primerMw, 2)} Da`}
                                </span>
                              ) : null}
                            </div>
                          ) : (
                            <div className="registry-plasmid-map-linked-primers">
                              Click an oligo arrow in the sequence view to inspect stats.
                            </div>
                          )
                        ) : null}
                      </>
                    ) : selectedRegistryAttachments.length === 0 ? (
                      <div className="empty">No sequence attachment found for this plasmid.</div>
                    ) : (
                      <div className="empty">Attach a {SEQUENCE_MAP_FILE_LABEL} file to view a plasmid map.</div>
                    )}
                  </div>
                ) : null}
                {treeLoading ? <div className="empty">Loading hierarchy...</div> : null}
                {!treeLoading && treeLoadError ? <div className="status">{treeLoadError}</div> : null}
                {!treeLoading && !treeLoadError && treeGraph.byId.size === 0 ? (
                  <div className="empty">No registry items available for hierarchy view.</div>
                ) : null}
                {!treeLoading && !treeLoadError && treeGraph.byId.size > 0 ? (
                  viewerMode === "split" && !selectedHierarchyItem ? (
                    <div className="empty">Click an entry in the table to display its hierarchy.</div>
                  ) : visibleFlowLayouts.length === 0 ? (
                    <div className="empty">No flow layout available.</div>
                  ) : (
                    <div className="registry-flow-groups">
                      {visibleFlowLayouts.map((layout, layoutIndex) => {
                        const flowGroupTitle =
                          viewerMode === "split"
                            ? selectedHierarchyItem
                              ? `${selectedHierarchyItem.name} hierarchy`
                              : "Selected hierarchy"
                            : `Hierarchy map${visibleFlowLayouts.length > 1 ? ` ${layoutIndex + 1}` : ""}`;
                        return (
                          <section key={`flow-${layout.name}`} className="registry-flow-group">
                            <button
                              type="button"
                              className="registry-section-toggle registry-flow-section-toggle"
                              aria-expanded={hierarchySummaryOpen}
                              onClick={() => setHierarchySummaryOpen((current) => !current)}
                            >
                              <ChevronDown size={16} className={hierarchySummaryOpen ? "" : "collapsed"} />
                              <h4>
                                {flowGroupTitle}
                                {viewerMode !== "split" && visibleFlowLayouts.length > 1 ? ` (${layoutIndex + 1}/${visibleFlowLayouts.length})` : ""}
                              </h4>
                            </button>
                            {hierarchySummaryOpen ? (
                            <div className="registry-flow-canvas-wrap registry-workspace-hierarchy-wrap">
                              <div className="registry-workspace-hierarchy-stack">
                                {Array.from(
                                  layout.nodes
                                    .slice()
                                    .sort((left, right) => left.y - right.y || left.x - right.x)
                                    .reduce((levels, node) => {
                                      const levelKey = String(Math.round(node.y));
                                      const level = levels.get(levelKey) ?? [];
                                      level.push(node);
                                      levels.set(levelKey, level);
                                      return levels;
                                    }, new Map<string, typeof layout.nodes>())
                                    .values()
                                ).map((levelNodes, levelIndex, levels) => (
                                  <div key={`flow-level-${layout.name}-${levelIndex}`} className="registry-workspace-hierarchy-level">
                                    <div className="registry-workspace-hierarchy-row">
                                      {levelNodes.map((node) => {
                                    const isOutsideSelection =
                                      viewerMode === "split" && selectedHierarchyIds
                                        ? !selectedHierarchyIds.has(node.id)
                                        : false;
                                    const isDimmed =
                                      (activeTab !== "All" && node.item.kind !== activeTab) || isOutsideSelection;
                                    const isSelected = selectedRegistryId === node.id;
                                    const plasmidBadge =
                                      node.item.kind === "Plasmid" &&
                                      typeof node.item.metadata?.plasmidId === "string"
                                        ? node.item.metadata.plasmidId
                                        : null;
                                    const linkedNotebookCount = entryLinkCountByRegistryId.get(node.id) ?? 0;
                                    return (
                                      <button
                                        key={`flow-node-${layout.name}-${node.id}`}
                                        type="button"
                                        className={`registry-flow-node registry-colored-node ${isDimmed ? "dimmed" : ""} ${isSelected ? "selected" : ""}`}
                                        style={getRegistryNodeStyle(node.item.kind)}
                                        onClick={() => setSelectedRegistryId(node.id)}
                                        onDoubleClick={() => {
                                          if (node.item.canEdit === false) return;
                                          handleEdit(node.item);
                                        }}
                                        title={`Select ${node.item.name}`}
                                      >
                                        <div className="registry-flow-node-title registry-colored-node-title">
                                          <span className="registry-colored-node-dot" aria-hidden="true" />
                                          <strong>{node.item.name}</strong>
                                          {plasmidBadge ? (
                                            <span className="registry-tree-chip">{plasmidBadge}</span>
                                          ) : null}
                                        </div>
                                        <span className="registry-flow-node-meta registry-colored-node-meta">
                                          {displayRegistryKindLabel(node.item.kind)} | #{node.item.id}
                                        </span>
                                        {linkedNotebookCount > 0 ? (
                                          <span
                                            className="registry-flow-node-link-meta is-action"
                                            onClick={(event) => {
                                              event.preventDefault();
                                              event.stopPropagation();
                                              openLinkedNotebookPopup(node.item);
                                            }}
                                            title="View linked notebook entries"
                                          >
                                            ↔ {linkedNotebookCount} notebook link(s)
                                          </span>
                                        ) : null}
                                      </button>
                                    );
                                      })}
                                    </div>
                                    {levelIndex < levels.length - 1 ? (
                                      <span className="registry-workspace-hierarchy-arrow">↓</span>
                                    ) : null}
                                  </div>
                                ))}
                              </div>
                            </div>
                            ) : null}
                          </section>
                        );
                      })}
                    </div>
                  )
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
        <div className="registry-pagination">
          <button
            className="ghost small"
            type="button"
            onClick={() => onPageChange(Math.max(0, page - 1))}
            disabled={page === 0}
          >
            Prev
          </button>
          <span>
            {total === 0
              ? "0"
              : `${page * pageSize + 1}-${Math.min(total, (page + 1) * pageSize)} of ${total}`}
          </span>
          <button
            className="ghost small"
            type="button"
            onClick={() => onPageChange(page + 1)}
            disabled={(page + 1) * pageSize >= total}
          >
            Next
          </button>
        </div>
      </div>

      {createOpen ? (
        <div className="modal-backdrop registry-modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal registry-modal">
            <div className="modal-header">
              <div>
                <h3>{editingId ? "Edit registry entry" : "New registry entry"}</h3>
              </div>
              <button className="ghost icon-button registry-modal-close" type="button" onClick={handleClose} aria-label="Close">
                <X size={16} />
              </button>
            </div>
            {error ? <div className="status error registry-error-banner">{error}</div> : null}
            <div className="registry-form">
              <div className="registry-entry-left">
                <div className="registry-entry-top-row">
                  <FloatingField
                    className="registry-span-3"
                    label="Registry type"
                    value={kind}
                    onChange={(event) => {
                      setKind(event.target.value);
                    }}
                    as="select"
                  >
                    {kinds.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </FloatingField>
                  <FloatingField
                    className="registry-span-3"
                    label={kind === "Protein" ? "Name" : "Asset name"}
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                  />
                </div>
              {kind === "Protein" ? (
                <div className="registry-protein-chains registry-span-6">
                  <div className="registry-protein-chains-header">
                    <span>Protein chains</span>
                    <button type="button" className="ghost small" onClick={addProteinChain}>
                      Add chain
                    </button>
                  </div>
                  {proteinChains.length === 0 ? (
                    <button type="button" className="ghost small" onClick={addProteinChain}>
                      Add the first chain
                    </button>
                  ) : (
                    <div className="registry-protein-chains-list">
                      {proteinChains.map((chain, index) => (
                        <div key={`protein-chain-${index}`} className="registry-protein-chain-row">
                          <FloatingField
                            label={`Chain ${index + 1} name`}
                            value={chain.name}
                            onChange={(event) => updateProteinChain(index, "name", event.target.value)}
                          />
                          <FloatingField
                            label={`Chain ${index + 1} amino acid sequence`}
                            value={chain.sequence}
                            onChange={(event) => updateProteinChain(index, "sequence", event.target.value)}
                            as="textarea"
                            rows={3}
                          />
                          <button
                            type="button"
                            className="ghost small"
                            onClick={() => removeProteinChain(index)}
                            disabled={proteinChains.length === 1}
                          >
                            Remove
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : null}
              {kind === "Plasmid" ? (
                <>
                  <FloatingField
                    className="registry-span-3"
                    label="Plasmid ID (pXX0001)"
                    value={plasmidId}
                    onChange={(event) => setPlasmidId(event.target.value)}
                  />
                  <div className="snapgene-assist registry-map-upload-compact registry-span-3">
                    <div className="snapgene-header">
                      <label className="ghost small file-button">
                        <Upload size={14} />
                        <span>Upload map</span>
                        <input
                          type="file"
                          accept={SEQUENCE_MAP_FILE_ACCEPT}
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (file) {
                              handleSnapgeneFile(file);
                            }
                            event.target.value = "";
                          }}
                        />
                      </label>
                    </div>
                    {snapgeneStatus ? <div className="status">{snapgeneStatus}</div> : null}
                    {snapgeneError ? <div className="status error">{snapgeneError}</div> : null}
                  </div>
                  <FloatingField className="registry-span-3" label="Insert" value={plasmidInsert} onChange={(event) => setPlasmidInsert(event.target.value)} />
                  <FloatingField
                    className="registry-span-3"
                    label="Backbone"
                    value={backbone}
                    onChange={(event) => setBackbone(event.target.value)}
                    list="backbone-options"
                  />
                  <datalist id="backbone-options">
                    {backboneOptions.map((option) => (
                      <option key={option} value={option} />
                    ))}
                  </datalist>
                  <div className="registry-resistance-picker registry-span-3">
                    <span>Resistance</span>
                    <div>
                      {resistanceOptions.map((option) => (
                        <button
                          key={option}
                          type="button"
                          className={resistance.includes(option) ? "active" : ""}
                          onClick={() => {
                            setResistance((prev) =>
                              prev.includes(option) ? prev.filter((value) => value !== option) : [...prev, option]
                            );
                          }}
                        >
                          {option}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="registry-plasmid-status-row registry-span-3">
                    <FloatingField className="registry-advanced-field registry-status-field" label="Status" value={status} onChange={(event) => setStatus(event.target.value)} />
                    <FloatingField className="registry-advanced-field registry-location-field" label="Location" value={location} onChange={(event) => setLocation(event.target.value)} />
                  </div>
                  <FloatingField
                    className="registry-advanced-field registry-span-2 registry-centered-field registry-concentration-field"
                    label="Concentration (ng/uL)"
                    value={concentration}
                    onChange={(event) => setConcentration(event.target.value)}
                  />
                  <FloatingField
                    className="registry-advanced-field registry-span-2"
                    label="UniProt ID (optional)"
                    value={uniprotId}
                    onChange={(event) => setUniprotId(event.target.value)}
                  />
                  <button
                    className={`ghost registry-toggle-field registry-advanced-field registry-span-2${sequenced ? " active" : ""}`}
                    type="button"
                    onClick={() => setSequenced((prev) => !prev)}
                  >
                    <span className="registry-toggle-field-state">{sequenced ? "Sequenced" : "Not sequenced"}</span>
                  </button>
                  <FloatingField
                    className="registry-span-6"
                    label="Sequence of insert/ORF (AA)"
                    value={sequenceAA}
                    onChange={(event) => setSequenceAA(event.target.value)}
                  />
                  {proteinsToShow.length > 0 ? (
                    <div className="orf-summary registry-advanced-field registry-span-6">
                      <div className="orf-header">Detected ORFs</div>
                      <div className="orf-list">
                        {proteinsToShow.slice(0, 3).map((protein, index) => {
                          const label = protein.gene || protein.product || protein.name || `ORF ${index + 1}`;
                          const length = protein.sequenceLength ?? protein.sequenceAA?.length;
                          const mw = protein.molecularWeightDa;
                          const epsilon = protein.molarExtinctionCoeff;
                          const cleavedLength = protein.cleavedSequenceLength;
                          const cleavedMw = protein.cleavedMolecularWeightDa;
                          const cleavedEpsilon = protein.cleavedMolarExtinctionCoeff;
                          const tag = protein.tag ? `${protein.tag}${protein.tagLocation ? ` (${protein.tagLocation})` : ""}` : null;
                          return (
                            <div key={`${protein.name}-${index}`} className="orf-card">
                              <div className="orf-title">
                                <strong>{label}</strong>
                                {protein.isTarget ? <span className="orf-badge">target</span> : null}
                              </div>
                              <div className="orf-meta">
                                {length ? <span>Full: {length} aa</span> : null}
                                {mw ? <span>MW: {Math.round(mw)} Da</span> : null}
                                {epsilon ? <span>epsilon280: {Math.round(epsilon)}</span> : null}
                                {tag ? <span>{tag}</span> : null}
                              </div>
                              {protein.cleavageSite && (cleavedLength || cleavedMw || cleavedEpsilon) ? (
                                <div className="orf-meta">
                                  <span>After {protein.cleavageSite}</span>
                                  {cleavedLength ? <span>{cleavedLength} aa</span> : null}
                                  {cleavedMw ? <span>MW: {Math.round(cleavedMw)} Da</span> : null}
                                  {cleavedEpsilon ? <span>epsilon280: {Math.round(cleavedEpsilon)}</span> : null}
                                </div>
                              ) : null}
                              <div className="orf-annotation">
                                <div className="annotation-section-header">
                                  <span>Domains</span>
                                  <button
                                    type="button"
                                    className="ghost small annotation-button"
                                    onClick={() => {
                                      setEncodedProteins((prev) =>
                                        prev.map((entry, idx) => {
                                          if (idx !== index) return entry;
                                          const nextDomains = entry.domains ?? [];
                                          return {
                                            ...entry,
                                            domains: [...nextDomains, createDomainRow()]
                                          };
                                        })
                                      );
                                    }}
                                  >
                                    Add domain
                                  </button>
                                </div>
                                {protein.domains && protein.domains.length > 0 ? (
                                  <div className="annotation-grid">
                                    <div className="annotation-row domain header">
                                      <span>Name</span>
                                      <span>Start</span>
                                      <span>End</span>
                                      <span>Color</span>
                                      <span>Description</span>
                                      <span>Status</span>
                                      <span />
                                    </div>
                                    {protein.domains.map((row, rowIndex) => (
                                      <div key={`orf-domain-${index}-${rowIndex}`} className="annotation-row domain">
                                        <input
                                          value={row.name}
                                          onChange={(event) =>
                                            setEncodedProteins((prev) =>
                                              prev.map((entry, idx) => {
                                                if (idx !== index) return entry;
                                                const updated = entry.domains ? [...entry.domains] : [];
                                                updated[rowIndex] = { ...updated[rowIndex], name: event.target.value };
                                                return { ...entry, domains: updated };
                                              })
                                            )
                                          }
                                          placeholder="Domain name"
                                        />
                                        <input
                                          type="number"
                                          value={row.start}
                                          onChange={(event) =>
                                            setEncodedProteins((prev) =>
                                              prev.map((entry, idx) => {
                                                if (idx !== index) return entry;
                                                const updated = entry.domains ? [...entry.domains] : [];
                                                updated[rowIndex] = { ...updated[rowIndex], start: event.target.value };
                                                return { ...entry, domains: updated };
                                              })
                                            )
                                          }
                                          placeholder="Start"
                                        />
                                        <input
                                          type="number"
                                          value={row.end}
                                          onChange={(event) =>
                                            setEncodedProteins((prev) =>
                                              prev.map((entry, idx) => {
                                                if (idx !== index) return entry;
                                                const updated = entry.domains ? [...entry.domains] : [];
                                                updated[rowIndex] = { ...updated[rowIndex], end: event.target.value };
                                                return { ...entry, domains: updated };
                                              })
                                            )
                                          }
                                          placeholder="End"
                                        />
                                        <input
                                          value={row.color}
                                          onChange={(event) =>
                                            setEncodedProteins((prev) =>
                                              prev.map((entry, idx) => {
                                                if (idx !== index) return entry;
                                                const updated = entry.domains ? [...entry.domains] : [];
                                                updated[rowIndex] = { ...updated[rowIndex], color: event.target.value };
                                                return { ...entry, domains: updated };
                                              })
                                            )
                                          }
                                          placeholder="#hex"
                                        />
                                        <input
                                          value={row.description}
                                          onChange={(event) =>
                                            setEncodedProteins((prev) =>
                                              prev.map((entry, idx) => {
                                                if (idx !== index) return entry;
                                                const updated = entry.domains ? [...entry.domains] : [];
                                                updated[rowIndex] = { ...updated[rowIndex], description: event.target.value };
                                                return { ...entry, domains: updated };
                                              })
                                            )
                                          }
                                          placeholder="Description"
                                        />
                                        <input
                                          value={row.status}
                                          onChange={(event) =>
                                            setEncodedProteins((prev) =>
                                              prev.map((entry, idx) => {
                                                if (idx !== index) return entry;
                                                const updated = entry.domains ? [...entry.domains] : [];
                                                updated[rowIndex] = { ...updated[rowIndex], status: event.target.value };
                                                return { ...entry, domains: updated };
                                              })
                                            )
                                          }
                                          placeholder="Status"
                                        />
                                        <button
                                          type="button"
                                          className="ghost small annotation-button"
                                          onClick={() => {
                                            setEncodedProteins((prev) =>
                                              prev.map((entry, idx) => {
                                                if (idx !== index) return entry;
                                                const updated = entry.domains ? entry.domains.filter((_, i) => i !== rowIndex) : [];
                                                return { ...entry, domains: updated };
                                              })
                                            );
                                          }}
                                        >
                                          Remove
                                        </button>
                                      </div>
                                    ))}
                                  </div>
                                ) : (
                                  <div className="annotation-empty">No domains yet.</div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                        {proteinsToShow.length > 3 ? (
                          <div className="orf-note">Showing top 3 ORFs. Full list in registry metadata.</div>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                </>
              ) : null}
              {kind === "Protein preparation" ? (
                <>
                  <FloatingField className="registry-span-3" label="Aliquot label" value={aliquotLabel} onChange={(event) => setAliquotLabel(event.target.value)} />
                  <FloatingField
                    className="registry-span-2"
                    label="Concentration (mg/mL)"
                    value={concentrationMgMl}
                    onChange={(event) => setConcentrationMgMl(event.target.value)}
                  />
                  <FloatingField
                    className="registry-advanced-field registry-span-2"
                    label="Concentration (uM)"
                    value={concentrationUm}
                    onChange={(event) => setConcentrationUm(event.target.value)}
                  />
                  <FloatingField className="registry-advanced-field registry-span-2" label="A260/A280" value={a260a280} onChange={(event) => setA260a280(event.target.value)} />
                  <FloatingField
                    className="registry-span-2"
                    label="Molecular weight (Da)"
                    value={molecularWeightDa}
                    onChange={(event) => setMolecularWeightDa(event.target.value)}
                  />
                  <FloatingField
                    className="registry-advanced-field registry-span-2"
                    label="Molar extinction coeff (M-1 cm-1)"
                    value={molarExtinctionCoeff}
                    onChange={(event) => setMolarExtinctionCoeff(event.target.value)}
                  />
                  <FloatingField label="Storage buffer" value={storageBuffer} onChange={(event) => setStorageBuffer(event.target.value)} />
                  <FloatingField
                    className="registry-advanced-field registry-span-2"
                    label="Aliquot size (uL)"
                    value={aliquotSizeUl}
                    onChange={(event) => setAliquotSizeUl(event.target.value)}
                  />
                  <FloatingField
                    className="registry-span-3"
                    label="Theoretical protein"
                    value={proteinRefId}
                    onChange={(event) => setProteinRefId(event.target.value)}
                    as="select"
                  >
                    <option value="">Select protein</option>
                    {theoreticalProteinOptions.map((protein) => (
                      <option key={protein.id} value={protein.id}>
                        {protein.name}
                      </option>
                    ))}
                  </FloatingField>
                  <FloatingField
                    className="registry-span-3"
                    label="Linked plasmid"
                    value={plasmidRefId}
                    onChange={(event) => setPlasmidRefId(event.target.value)}
                    as="select"
                  >
                    <option value="">Select plasmid</option>
                    {plasmidOptions.map((plasmid) => (
                      <option key={plasmid.id} value={plasmid.id}>
                        {plasmid.metadata?.plasmidId ? `${plasmid.name} (${plasmid.metadata.plasmidId})` : plasmid.name}
                      </option>
                    ))}
                  </FloatingField>
                  <FloatingField
                    className="registry-advanced-field registry-span-3"
                    label="Expression system"
                    value={expressionSystem}
                    onChange={(event) => setExpressionSystem(event.target.value)}
                  />
                  <FloatingField className="registry-advanced-field registry-span-2" label="Species" value={species} onChange={(event) => setSpecies(event.target.value)} />
                  <FloatingField
                    className="registry-advanced-field registry-span-3"
                    label="Primary UniProt ID (optional)"
                    value={uniprotId}
                    onChange={(event) => setUniprotId(event.target.value)}
                  />
                  <div className="registry-complex-members registry-advanced-field">
                    <div className="registry-complex-members-header">
                      <span>Complex members (optional)</span>
                      <button type="button" className="ghost small" onClick={addComplexMember}>
                        Add member
                      </button>
                    </div>
                    {complexMembers.length === 0 ? (
                      <div className="registry-complex-members-empty">
                        Add subunits for complexes (for example `TIMELESS` + `TIPIN`).
                      </div>
                    ) : (
                      <div className="registry-complex-members-list">
                        {complexMembers.map((member, index) => (
                          <div key={`complex-member-${index}`} className="registry-complex-member-row">
                            <input
                              value={member.name}
                              onChange={(event) => updateComplexMember(index, "name", event.target.value)}
                              placeholder="Protein name"
                            />
                            <input
                              value={member.uniprotId}
                              onChange={(event) => updateComplexMember(index, "uniprotId", event.target.value)}
                              placeholder="UniProt ID"
                            />
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={member.stoichiometry}
                              onChange={(event) => updateComplexMember(index, "stoichiometry", event.target.value)}
                              placeholder="Stoichiometry"
                            />
                            <button
                              type="button"
                              className="ghost small"
                              onClick={() => removeComplexMember(index)}
                            >
                              Remove
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <button
                    className={`ghost registry-toggle-field registry-advanced-field registry-span-2${available ? " active" : ""}`}
                    type="button"
                    onClick={() => setAvailable((prev) => !prev)}
                  >
                    Available: {available ? "Yes" : "No"}
                  </button>
                  <FloatingField className="registry-advanced-field registry-span-2" label="Prepped by" value={preppedBy} onChange={(event) => setPreppedBy(event.target.value)} />
                  <FloatingField
                    className="registry-advanced-field registry-span-2"
                    label="Prepped on"
                    value={preppedOn}
                    onChange={(event) => setPreppedOn(event.target.value)}
                    type="date"
                  />
                  <FloatingField className="registry-advanced-field registry-span-2" label="# Aliquots" value={aliquotCount} onChange={(event) => setAliquotCount(event.target.value)} />
                  <FloatingField className="registry-advanced-field registry-span-2" label="Location" value={location} onChange={(event) => setLocation(event.target.value)} />
                </>
              ) : null}
              {kind === "Expression" ? (
                <>
                  <FloatingField
                    className="registry-span-3"
                    label="Plasmid"
                    value={expressionPlasmidRefId}
                    onChange={(event) => setExpressionPlasmidRefId(event.target.value)}
                    as="select"
                  >
                    <option value="">Select plasmid</option>
                    {plasmidOptions.map((plasmid) => (
                      <option key={plasmid.id} value={plasmid.id}>
                        {plasmid.metadata?.plasmidId ? `${plasmid.name} (${plasmid.metadata.plasmidId})` : plasmid.name}
                      </option>
                    ))}
                  </FloatingField>
                  <FloatingField
                    className="registry-span-3"
                    label="Expression strain"
                    value={expressionStrain}
                    onChange={(event) => setExpressionStrain(event.target.value)}
                  />
                  <FloatingField
                    className="registry-advanced-field registry-span-3"
                    label="Virus used"
                    value={virusRefId}
                    onChange={(event) => setVirusRefId(event.target.value)}
                    as="select"
                  >
                    <option value="">Select virus</option>
                    {virusOptions.map((virus) => (
                      <option key={virus.id} value={virus.id}>
                        {virus.name}
                      </option>
                    ))}
                  </FloatingField>
                  <FloatingField
                    className="registry-advanced-field registry-span-2"
                    label="Volume of virus used"
                    value={virusVolume}
                    onChange={(event) => setVirusVolume(event.target.value)}
                  />
                  <FloatingField className="registry-span-2" label="Start date" value={startDate} onChange={(event) => setStartDate(event.target.value)} type="date" />
                  <FloatingField className="registry-span-2" label="Harvest date" value={harvestDate} onChange={(event) => setHarvestDate(event.target.value)} type="date" />
                  <FloatingField
                    className="registry-span-2"
                    label="Volume per flask (L)"
                    value={volumePerFlaskL}
                    onChange={(event) => setVolumePerFlaskL(event.target.value)}
                  />
                  <FloatingField className="registry-advanced-field registry-span-3" label="Media" value={media} onChange={(event) => setMedia(event.target.value)} />
                  <FloatingField
                    className="registry-advanced-field registry-span-2"
                    label="Total volume (L)"
                    value={totalVolumeL}
                    onChange={(event) => setTotalVolumeL(event.target.value)}
                  />
                  <FloatingField
                    className="registry-advanced-field registry-span-2"
                    label="[IPTG] induction (mM)"
                    value={iptgMm}
                    onChange={(event) => setIptgMm(event.target.value)}
                  />
                  <FloatingField className="registry-advanced-field registry-span-2" label="OD induction" value={odInduction} onChange={(event) => setOdInduction(event.target.value)} />
                  <FloatingField className="registry-advanced-field registry-span-2" label="Temperature" value={temperature} onChange={(event) => setTemperature(event.target.value)} />
                  <FloatingField
                    className="registry-advanced-field registry-span-2"
                    label="Induction time"
                    value={inductionTime}
                    onChange={(event) => setInductionTime(event.target.value)}
                  />
                  <FloatingField className="registry-advanced-field registry-span-2" label="Aliquot" value={aliquot} onChange={(event) => setAliquot(event.target.value)} />
                  <FloatingField
                    className="registry-advanced-field registry-span-2"
                    label="YFP at harvest"
                    value={yfpAtHarvest}
                    onChange={(event) => setYfpAtHarvest(event.target.value)}
                  />
                  <button
                    className={`ghost registry-toggle-field registry-advanced-field registry-span-2${purified ? " active" : ""}`}
                    type="button"
                    onClick={() => setPurified((prev) => !prev)}
                  >
                    Purified: {purified ? "Yes" : "No"}
                  </button>
                  <FloatingField className="registry-advanced-field registry-span-2" label="Location" value={location} onChange={(event) => setLocation(event.target.value)} />
                </>
              ) : null}
              {kind === "Primers" ? (
                <>
                  <FloatingField
                    label="Oligo ID (LF0001)"
                    value={primerId}
                    onChange={(event) => setPrimerId(event.target.value)}
                  />
                  <FloatingField
                    label="Sequence"
                    value={primerSequence}
                    onChange={(event) => setPrimerSequence(event.target.value)}
                    as="textarea"
                    rows={2}
                  />
                  <FloatingField label="Length" value={primerLength} onChange={(event) => setPrimerLength(event.target.value)} />
                  <FloatingField className="registry-advanced-field" label="MW (Da)" value={primerMw} onChange={(event) => setPrimerMw(event.target.value)} />
                  <FloatingField
                    className="registry-advanced-field"
                    label="GC content"
                    value={primerGcContent}
                    onChange={(event) => setPrimerGcContent(event.target.value)}
                  />
                  <FloatingField label="Tm (°C)" value={primerTm} onChange={(event) => setPrimerTm(event.target.value)} />
                  <FloatingField className="registry-advanced-field registry-short-field" label="Company" value={primerCompany} onChange={(event) => setPrimerCompany(event.target.value)} />
                  <FloatingField
                    className="registry-advanced-field registry-short-field"
                    label="Purification"
                    value={primerPurification}
                    onChange={(event) => setPrimerPurification(event.target.value)}
                  />
                  <FloatingField
                    className="registry-advanced-field"
                    label="Scale (µmol)"
                    value={primerScaleUmol}
                    onChange={(event) => setPrimerScaleUmol(event.target.value)}
                  />
                  <FloatingField
                    className="registry-advanced-field"
                    label="Yield (µg)"
                    value={primerYieldUg}
                    onChange={(event) => setPrimerYieldUg(event.target.value)}
                  />
                  <FloatingField
                    className="registry-advanced-field"
                    label="Yield (nmol)"
                    value={primerYieldNmol}
                    onChange={(event) => setPrimerYieldNmol(event.target.value)}
                  />
                  <FloatingField
                    className="registry-advanced-field"
                    label="Concentration (µM)"
                    value={primerConcentrationUm}
                    onChange={(event) => setPrimerConcentrationUm(event.target.value)}
                  />
                  <FloatingField
                    className="registry-advanced-field"
                    label="Concentration (ng/µL)"
                    value={primerConcentrationNgUl}
                    onChange={(event) => setPrimerConcentrationNgUl(event.target.value)}
                  />
                </>
              ) : null}
              {kind === "Cryo-EM Grid" ? (
                <>
                  <FloatingField className="registry-span-2" label="Grid ID" value={gridId} onChange={(event) => setGridId(event.target.value)} />
                  <FloatingField className="registry-span-2" label="Project" value={gridProject} onChange={(event) => setGridProject(event.target.value)} />
                  <FloatingField className="registry-span-2" label="Grid type" value={gridType} onChange={(event) => setGridType(event.target.value)} />
                  <FloatingField className="registry-advanced-field registry-span-2" label="Material" value={gridMaterial} onChange={(event) => setGridMaterial(event.target.value)} />
                  <FloatingField className="registry-advanced-field registry-span-1" label="Mesh size" value={gridMeshSize} onChange={(event) => setGridMeshSize(event.target.value)} />
                  <FloatingField className="registry-advanced-field registry-span-1" label="Hole size" value={gridHoleSize} onChange={(event) => setGridHoleSize(event.target.value)} />
                  <FloatingField className="registry-advanced-field registry-span-1" label="Thickness" value={gridThickness} onChange={(event) => setGridThickness(event.target.value)} />
                  <FloatingField className="registry-advanced-field registry-span-2" label="Lot number" value={gridLotNumber} onChange={(event) => setGridLotNumber(event.target.value)} />
                  <FloatingField className="registry-advanced-field registry-span-2" label="Status" value={gridStatus} onChange={(event) => setGridStatus(event.target.value)} />
                  <FloatingField
                    className="registry-span-3"
                    label="Storage location"
                    value={gridStorageLocation}
                    onChange={(event) => setGridStorageLocation(event.target.value)}
                  />
                  <FloatingField
                    className="registry-span-3"
                    label="Sample (Protein prep)"
                    value={sampleRefId}
                    onChange={(event) => setSampleRefId(event.target.value)}
                    as="select"
                  >
                    <option value="">Select sample</option>
                    {proteinOptions.map((sample) => (
                      <option key={sample.id} value={sample.id}>
                        {sample.name}
                      </option>
                    ))}
                  </FloatingField>
                  <FloatingField
                    className="registry-advanced-field registry-span-2"
                    label="Sample concentration"
                    value={sampleConcentration}
                    onChange={(event) => setSampleConcentration(event.target.value)}
                  />
                  <FloatingField className="registry-advanced-field registry-span-4" label="Sample buffer" value={sampleBuffer} onChange={(event) => setSampleBuffer(event.target.value)} />
                  <FloatingField
                    className="registry-advanced-field registry-span-4"
                    label="Sample additives"
                    value={sampleAdditives}
                    onChange={(event) => setSampleAdditives(event.target.value)}
                  />
                  <FloatingField
                    className="registry-advanced-field registry-span-2"
                    label="Applied volume (uL)"
                    value={appliedVolumeUl}
                    onChange={(event) => setAppliedVolumeUl(event.target.value)}
                  />
                  <FloatingField className="registry-advanced-field registry-span-1" label="Blot time (s)" value={blotTimeS} onChange={(event) => setBlotTimeS(event.target.value)} />
                  <FloatingField className="registry-advanced-field registry-span-1" label="Blot force" value={blotForce} onChange={(event) => setBlotForce(event.target.value)} />
                  <FloatingField className="registry-advanced-field registry-span-1" label="Humidity (%)" value={humidityPercent} onChange={(event) => setHumidityPercent(event.target.value)} />
                  <FloatingField className="registry-advanced-field registry-span-1" label="Temperature (C)" value={temperatureC} onChange={(event) => setTemperatureC(event.target.value)} />
                  <FloatingField className="registry-advanced-field registry-span-2" label="Plunge medium" value={plungeMedium} onChange={(event) => setPlungeMedium(event.target.value)} />
                  <FloatingField className="registry-advanced-field registry-span-2" label="Glow discharge" value={glowDischarge} onChange={(event) => setGlowDischarge(event.target.value)} />
                  <FloatingField className="registry-advanced-field registry-span-2" label="Ice quality" value={iceQuality} onChange={(event) => setIceQuality(event.target.value)} />
                  <FloatingField className="registry-advanced-field registry-span-2" label="Microscope" value={microscope} onChange={(event) => setMicroscope(event.target.value)} />
                  <FloatingField className="registry-advanced-field registry-span-2" label="Session ID" value={sessionId} onChange={(event) => setSessionId(event.target.value)} />
                  <FloatingField className="registry-advanced-field registry-span-1" label="Magnification" value={magnification} onChange={(event) => setMagnification(event.target.value)} />
                  <FloatingField className="registry-advanced-field registry-span-1" label="Pixel size (A)" value={pixelSizeA} onChange={(event) => setPixelSizeA(event.target.value)} />
                  <FloatingField className="registry-advanced-field registry-span-2" label="Defocus range" value={defocusRange} onChange={(event) => setDefocusRange(event.target.value)} />
                  <FloatingField className="registry-advanced-field registry-span-1" label="Dose (e-/A^2)" value={doseEPerA2} onChange={(event) => setDoseEPerA2(event.target.value)} />
                  <FloatingField className="registry-advanced-field registry-span-1" label="Movies collected" value={moviesCollected} onChange={(event) => setMoviesCollected(event.target.value)} />
                  <FloatingField
                    className="registry-advanced-field"
                    label="Screening notes"
                    value={screeningNotes}
                    onChange={(event) => setScreeningNotes(event.target.value)}
                    as="textarea"
                    rows={2}
                  />
                  <FloatingField
                    className="registry-advanced-field"
                    label="Best areas"
                    value={bestAreas}
                    onChange={(event) => setBestAreas(event.target.value)}
                    as="textarea"
                    rows={2}
                  />
                  <FloatingField className="registry-advanced-field" label="Issues" value={issues} onChange={(event) => setIssues(event.target.value)} as="textarea" rows={2} />
                  <FloatingField
                    className="registry-advanced-field"
                    label="Linked datasets"
                    value={linkedDatasets}
                    onChange={(event) => setLinkedDatasets(event.target.value)}
                    as="textarea"
                    rows={2}
                  />
                  <FloatingField
                    className="registry-advanced-field"
                    label="Linked reports"
                    value={linkedReports}
                    onChange={(event) => setLinkedReports(event.target.value)}
                    as="textarea"
                    rows={2}
                  />
                </>
              ) : null}
              {kind === "Papers" ? (
                <>
                  <div className="paper-import-box registry-advanced-field">
                    <div className="registry-hierarchy-header">
                      <h4>Import citation</h4>
                      <span>Import from DOI or paper URL.</span>
                    </div>
                    <div className="paper-import-controls">
                      <input
                        placeholder="DOI URL or paper URL"
                        value={paperImportUrl}
                        onChange={(event) => setPaperImportUrl(event.target.value)}
                      />
                      <input
                        placeholder="DOI (optional)"
                        value={paperImportDoi}
                        onChange={(event) => setPaperImportDoi(event.target.value)}
                      />
                      <button className="ghost small" type="button" onClick={handleResolvePaperImport}>
                        Import
                      </button>
                    </div>
                    {paperImportStatus ? <p className="status">{paperImportStatus}</p> : null}
                  </div>
                  <FloatingField
                    label="Paper title"
                    value={paperTitle}
                    onChange={(event) => {
                      setPaperTitle(event.target.value);
                      setName(event.target.value);
                    }}
                  />
                  <FloatingField
                    label="Authors (comma separated)"
                    value={paperAuthors}
                    onChange={(event) => setPaperAuthors(event.target.value)}
                  />
                  <FloatingField
                    className="registry-span-4"
                    label="Journal"
                    value={paperJournal}
                    onChange={(event) => setPaperJournal(event.target.value)}
                  />
                  <FloatingField
                    className="registry-span-2"
                    label="Year"
                    value={paperYear}
                    onChange={(event) => setPaperYear(event.target.value)}
                  />
                  <FloatingField
                    className="registry-span-3"
                    label="DOI"
                    value={paperDoi}
                    onChange={(event) => setPaperDoi(event.target.value)}
                  />
                  <FloatingField
                    className="registry-advanced-field registry-span-3"
                    label="Paper URL"
                    value={paperUrl}
                    onChange={(event) => setPaperUrl(event.target.value)}
                  />
                  <FloatingField
                    className="registry-advanced-field registry-span-3"
                    label="PDF URL"
                    value={paperPdfUrl}
                    onChange={(event) => setPaperPdfUrl(event.target.value)}
                  />
                  <FloatingField
                    className="registry-advanced-field"
                    label="Abstract"
                    value={paperAbstract}
                    onChange={(event) => setPaperAbstract(event.target.value)}
                    as="textarea"
                    rows={3}
                  />
                </>
              ) : null}
                <FloatingField
                  label={kind === "Papers" ? "Description (one-line summary)" : "Description, storage, or link"}
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  as="textarea"
                  rows={3}
                />
                {editingId ? (
                  <div className="attachments registry-entry-attachments">
                    <div className="versions-header">
                      <h3>Attachments</h3>
                      <label className="ghost icon-button file-button" title="Upload attachment">
                        <Upload size={14} />
                        <input
                          type="file"
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (file && editingId) {
                              void (async () => {
                                try {
                                  const result = await onUploadAttachment(editingId, file);
                                  let attachmentsResult: Attachment[] | null = null;
                                  let uploadMeta: { proteinsExtracted?: boolean; proteinsError?: string } | undefined;
                                  if (Array.isArray(result)) {
                                    setAttachments(result);
                                    attachmentsResult = result;
                                  } else if (result && typeof result === "object") {
                                    const nextAttachments = (result as any).attachments;
                                    const registryItem = (result as any).registryItem;
                                    uploadMeta = (result as any).upload;
                                    if (Array.isArray(nextAttachments)) {
                                      setAttachments(nextAttachments);
                                      attachmentsResult = nextAttachments;
                                    }
                                    if (registryItem) {
                                      handleEdit(registryItem as RegistryItem);
                                    }
                                  }
                                  await maybeRecoverProteinsFromMap(editingId, file, attachmentsResult, uploadMeta);
                                } catch (uploadError) {
                                  const message = uploadError instanceof Error ? uploadError.message : "Attachment upload failed.";
                                  setError(message);
                                }
                              })();
                            }
                            event.target.value = "";
                          }}
                        />
                      </label>
                    </div>
                    {attachments.length === 0 ? (
                      <div className="empty">No attachments yet.</div>
                    ) : (
                      <div className="attachment-list">
                        {attachments.map((file) => (
                          <div key={file.id} className="attachment-row">
                            <div>
                              <a
                                href={file.fileUrl}
                                onClick={(event) => {
                                  event.preventDefault();
                                  handleDownloadAttachment(file);
                                }}
                              >
                                {file.fileName}
                              </a>
                              <span className="attachment-meta">
                                {file.sizeBytes ? `${Math.round(file.sizeBytes / 1024)} KB` : ""}
                              </span>
                            </div>
                            <div className="attachment-actions">
                              <button
                                className="ghost icon-button"
                                type="button"
                                title="Download"
                                onClick={() => handleDownloadAttachment(file)}
                              >
                                <Download size={14} />
                              </button>
                              <button
                                className="ghost icon-button"
                                type="button"
                                title="Remove"
                                onClick={() => {
                                  if (!editingId) return;
                                  deleteRegistryAttachment(editingId, file.id)
                                    .then(() => fetchRegistryAttachments(editingId))
                                    .then(setAttachments)
                                    .catch(() => setAttachments([]));
                                }}
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : null}
                {error ? <p className="status">{error}</p> : null}
                {success ? <p className="status">{success}</p> : null}
              </div>
              <div className="registry-entry-right">
                <div className="registry-hierarchy-editor">
                <div className="registry-hierarchy-header">
                  <h4>Connections</h4>
                </div>
                <div className="registry-hierarchy-graph-editor">
                  <div className="registry-hierarchy-relatives">
                    {selectedParentLinks.length > 0 ? (
                      <div className="registry-connection-list">
                        {selectedParentLinks.map((link) => (
                          <div key={`parent-link-${link.parentRegistryId}`} className="registry-connection-stack">
                            <div className="registry-connection-row parent">
                              <RegistryConnectionNode
                                name={link.parentItem?.name ?? `#${link.parentRegistryId}`}
                                kind={link.parentItem?.kind ?? "Unknown"}
                                id={link.parentRegistryId}
                              />
                              <span className="registry-connection-arrow">↓</span>
                              <button
                                type="button"
                                className="ghost icon-button"
                                aria-label="Remove parent connection"
                                onClick={() => removeParentLink(link.parentRegistryId)}
                              >
                                <X size={14} />
                              </button>
                            </div>
                            <button
                              className="registry-hierarchy-plus registry-hierarchy-plus-inline"
                              type="button"
                              onClick={() => openConnectionPicker("parent")}
                              aria-label="Add another parent connection"
                            >
                              <Plus size={16} />
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                  <div className="registry-hierarchy-spine">
                    {selectedParentLinks.length === 0 ? (
                      <button className="registry-hierarchy-plus" type="button" onClick={() => openConnectionPicker("parent")} aria-label="Add parent connection">
                        <Plus size={16} />
                      </button>
                    ) : null}
                    {connectionPickerMode === "parent" ? (
                      <div className="registry-connection-picker">
                        <Search size={14} />
                        <input
                          autoFocus
                          value={connectionQuery}
                          placeholder="Search parent entry"
                          onChange={(event) => {
                            setConnectionQuery(event.target.value);
                            setConnectionActiveIndex(0);
                          }}
                          onKeyDown={(event) => {
                            if (event.key === "Escape") {
                              closeConnectionPicker();
                            }
                            if (event.key === "ArrowDown") {
                              event.preventDefault();
                              setConnectionActiveIndex((prev) => Math.min(prev + 1, filteredConnectionCandidates.length - 1));
                            }
                            if (event.key === "ArrowUp") {
                              event.preventDefault();
                              setConnectionActiveIndex((prev) => Math.max(prev - 1, 0));
                            }
                            if (event.key === "Enter") {
                              event.preventDefault();
                              confirmConnectionCandidate(filteredConnectionCandidates[connectionActiveIndex]);
                            }
                          }}
                        />
                        <div className="registry-connection-results">
                          {filteredConnectionCandidates.map((candidate, index) => (
                            <button
                              key={candidate.id}
                              type="button"
                              className={`registry-connection-result${index === connectionActiveIndex ? " active" : ""}`}
                              style={getRegistryNodeStyle(candidate.kind)}
                              onMouseEnter={() => setConnectionActiveIndex(index)}
                              onClick={() => confirmConnectionCandidate(candidate)}
                            >
                              <strong>
                                <span className="registry-colored-node-dot" aria-hidden="true" />
                                {candidate.name}
                              </strong>
                              <span>{displayRegistryKindLabel(candidate.kind)}</span>
                            </button>
                          ))}
                          {filteredConnectionCandidates.length === 0 ? <div className="empty">No matching entries.</div> : null}
                        </div>
                      </div>
                    ) : null}
                    <RegistryConnectionNode name={name.trim() || "New registry entry"} kind={kind} isCurrent />
                    <button className="registry-hierarchy-plus" type="button" onClick={() => openConnectionPicker("child")} aria-label="Add child connection">
                      <Plus size={16} />
                    </button>
                    {connectionPickerMode === "child" ? (
                      <div className="registry-connection-picker">
                        <Search size={14} />
                        <input
                          autoFocus
                          value={connectionQuery}
                          placeholder="Search child entry"
                          onChange={(event) => {
                            setConnectionQuery(event.target.value);
                            setConnectionActiveIndex(0);
                          }}
                          onKeyDown={(event) => {
                            if (event.key === "Escape") {
                              closeConnectionPicker();
                            }
                            if (event.key === "ArrowDown") {
                              event.preventDefault();
                              setConnectionActiveIndex((prev) => Math.min(prev + 1, filteredConnectionCandidates.length - 1));
                            }
                            if (event.key === "ArrowUp") {
                              event.preventDefault();
                              setConnectionActiveIndex((prev) => Math.max(prev - 1, 0));
                            }
                            if (event.key === "Enter") {
                              event.preventDefault();
                              confirmConnectionCandidate(filteredConnectionCandidates[connectionActiveIndex]);
                            }
                          }}
                        />
                        <div className="registry-connection-results">
                          {filteredConnectionCandidates.map((candidate, index) => (
                            <button
                              key={candidate.id}
                              type="button"
                              className={`registry-connection-result${index === connectionActiveIndex ? " active" : ""}`}
                              style={getRegistryNodeStyle(candidate.kind)}
                              onMouseEnter={() => setConnectionActiveIndex(index)}
                              onClick={() => confirmConnectionCandidate(candidate)}
                            >
                              <strong>
                                <span className="registry-colored-node-dot" aria-hidden="true" />
                                {candidate.name}
                              </strong>
                              <span>{displayRegistryKindLabel(candidate.kind)}</span>
                            </button>
                          ))}
                          {filteredConnectionCandidates.length === 0 ? <div className="empty">No matching entries.</div> : null}
                        </div>
                      </div>
                    ) : null}
                  </div>
                  <div className="registry-hierarchy-relatives">
                    {selectedChildLinks.length > 0 ? (
                      <div className="registry-connection-list">
                        {selectedChildLinks.map((link) => (
                          <div key={`child-link-${link.childRegistryId}`} className="registry-connection-stack">
                            <div className="registry-connection-row child">
                              <span className="registry-connection-arrow">↓</span>
                              <RegistryConnectionNode
                                name={link.childItem?.name ?? `#${link.childRegistryId}`}
                                kind={link.childItem?.kind ?? "Unknown"}
                                id={link.childRegistryId}
                              />
                              <button
                                type="button"
                                className="ghost icon-button"
                                aria-label="Remove child connection"
                                onClick={() => removeChildLink(link.childRegistryId)}
                              >
                                <X size={14} />
                              </button>
                            </div>
                            <button
                              className="registry-hierarchy-plus registry-hierarchy-plus-inline"
                              type="button"
                              onClick={() => openConnectionPicker("child")}
                              aria-label="Add another child connection"
                            >
                              <Plus size={16} />
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
              </div>
            </div>
            <div className="modal-footer registry-entry-footer">
              <div className="registry-share-actions registry-footer-share-actions" aria-label="Registry entry visibility">
                <button
                  className={`ghost registry-share-mode${!isPublicEntry && registryShareItems.length === 0 ? " active" : ""}`}
                  type="button"
                  onClick={() => setIsPublicEntry(false)}
                >
                  <Lock size={16} />
                  Private
                </button>
                <button
                  className={`ghost registry-share-mode${isPublicEntry ? " active" : ""}`}
                  type="button"
                  onClick={() => setIsPublicEntry(true)}
                >
                  <Globe2 size={16} />
                  Everyone
                </button>
                <button
                  className={`ghost registry-share-mode${!isPublicEntry && registryShareItems.length > 0 ? " active" : ""}`}
                  type="button"
                  onClick={() => {
                    setIsPublicEntry(false);
                    const editingItem = editingId ? items.find((item) => item.id === editingId) : null;
                    if (editingItem) {
                      void handleOpenRegistryShare(editingItem);
                    } else {
                      void (async () => {
                        setRegistryShareTarget({
                          id: 0,
                          name: name.trim() || "New registry entry",
                          kind,
                          description,
                          metadata: {},
                          isPublic: false,
                          canEdit: true
                        } as RegistryItem);
                        setRegistryShareStatus("Save the entry before applying specific-person sharing.");
                        setRegistryShareItems([]);
                        setRegistryShareSelectedUserIds([]);
                        setRegistryShareAllUsers(false);
                        setRegistrySharePickerOpen(true);
                        setRegistryShareOpen(true);
                        try {
                          setRegistryShareUsers(await fetchUsers());
                        } catch {
                          setRegistryShareUsers([]);
                        }
                      })();
                    }
                  }}
                >
                  <UserPlus size={16} />
                  Specific people
                </button>
              </div>
              <div className="registry-entry-footer-actions">
                {editingId ? (
                  <button
                    className="danger"
                    type="button"
                    disabled={isSaving || isDeleting}
                    onClick={() => {
                      const editingItem = items.find((item) => item.id === editingId);
                      void handleDeleteRegistryItem({
                        id: editingId,
                        name: editingItem?.name ?? (name.trim() || `#${editingId}`),
                        canEdit: editingItem?.canEdit ?? true
                      });
                    }}
                  >
                    {isDeleting ? "Deleting..." : "Delete entry"}
                  </button>
                ) : null}
                <button className="primary" type="button" onClick={handleSubmit} disabled={isSaving}>
                  {isSaving ? "Saving..." : "Save entry"}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
      {linkedNotebookPopupItem ? (
        <div
          className="modal-backdrop"
          onClick={closeLinkedNotebookPopup}
        >
          <div className="modal linked-notebook-modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>Linked notebook entries</h3>
                <p>
                  {linkedNotebookPopupItem.name} ({linkedNotebookPopupItem.kind}) #{linkedNotebookPopupItem.id}
                </p>
              </div>
              <button
                className="ghost"
                type="button"
                onClick={closeLinkedNotebookPopup}
              >
                Close
              </button>
            </div>
            {linkedNotebookPopupLoading ? (
              <div className="empty">Loading linked notebook entries...</div>
            ) : linkedNotebookPopupLinks.length === 0 ? (
              <div className="empty">No linked notebook entries.</div>
            ) : (
              <div className="link-groups">
                {[
                  { key: "uses", label: "Used in entries", links: popupUsesLinks },
                  { key: "produces", label: "Produced by entries", links: popupProducesLinks }
                ].map((group) => (
                  <div key={`popup-${group.key}`} className="link-group">
                    <h4>{group.label}</h4>
                    {group.links.length === 0 ? (
                      <div className="empty">No links.</div>
                    ) : (
                      <div className="link-list">
                        {group.links.map((link) => (
                          <button
                            key={`popup-link-${link.id}`}
                            type="button"
                            className="link-row link-row-action"
                            onClick={() => openLinkedNotebookEntry(link.entryId, true)}
                            disabled={!onOpenNotebookEntry}
                          >
                            <div>
                              <strong>{link.entryTitle}</strong>
                              <span>{new Date(link.entryDate).toLocaleDateString()}</span>
                              {formatLinkDetails(link.details) ? (
                                <span className="link-details">{formatLinkDetails(link.details)}</span>
                              ) : null}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}
      {registryShareOpen && registryShareTarget ? (
        <div className="modal-backdrop" onClick={() => setRegistryShareOpen(false)}>
          <div className="modal share-modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>Share registry entry</h3>
                <p>{registryShareTarget.name}</p>
              </div>
              <button className="ghost" type="button" onClick={() => setRegistryShareOpen(false)}>
                Close
              </button>
            </div>
            <div className="share-form">
              <div className="share-user-picker" ref={registrySharePickerRef}>
                <button
                  className="share-user-toggle"
                  type="button"
                  onClick={() => setRegistrySharePickerOpen((prev) => !prev)}
                >
                  <span>
                    {registryShareAllUsers
                      ? `All users (${registryShareCandidateUsers.length})`
                      : registryShareSelectedUserIds.length > 0
                        ? `${registryShareSelectedUserIds.length} user${registryShareSelectedUserIds.length === 1 ? "" : "s"} selected`
                        : "Select users"}
                  </span>
                  <span aria-hidden="true">{registrySharePickerOpen ? "▴" : "▾"}</span>
                </button>
                {registrySharePickerOpen ? (
                  <div className="share-user-menu">
                    <label className="share-user-option share-user-option-all">
                      <input
                        type="checkbox"
                        checked={registryShareAllUsers}
                        onChange={(event) => {
                          const checked = event.target.checked;
                          setRegistryShareAllUsers(checked);
                          if (checked) {
                            setRegistryShareSelectedUserIds(registryShareCandidateUsers.map((candidate) => candidate.id));
                          } else {
                            setRegistryShareSelectedUserIds([]);
                          }
                        }}
                      />
                      <div>
                        <strong>Share with all users</strong>
                        <span>Share this entry with every user except the owner.</span>
                      </div>
                    </label>
                    <div className="share-user-divider" />
                    {registryShareCandidateUsers.length === 0 ? (
                      <div className="share-user-empty">No users available.</div>
                    ) : (
                      registryShareCandidateUsers.map((candidate) => (
                        <label
                          key={candidate.id}
                          className={`share-user-option${registryShareAllUsers ? " disabled" : ""}`}
                        >
                          <input
                            type="checkbox"
                            checked={registryShareAllUsers || registryShareSelectedUserIds.includes(candidate.id)}
                            disabled={registryShareAllUsers}
                            onChange={(event) => {
                              const checked = event.target.checked;
                              setRegistryShareSelectedUserIds((prev) => {
                                if (checked) {
                                  if (prev.includes(candidate.id)) return prev;
                                  return [...prev, candidate.id];
                                }
                                return prev.filter((userId) => userId !== candidate.id);
                              });
                            }}
                          />
                          <div>
                            <strong>{candidate.name}</strong>
                            <span>
                              {candidate.email}
                              {registrySharedUserIds.has(candidate.id) ? " · already shared" : ""}
                            </span>
                          </div>
                        </label>
                      ))
                    )}
                  </div>
                ) : null}
              </div>
              <button className="primary" type="button" onClick={handleRegistryShareSave} disabled={registryShareTarget.id === 0}>
                {registryShareTarget.id === 0 ? "Save entry first" : "Share"}
              </button>
            </div>
            {registryShareItems.length === 0 ? (
              <div className="empty">No shared users yet.</div>
            ) : (
              <div className="share-list">
                {registryShareItems.map((share) => (
                  <div key={share.id} className="share-row">
                    <div>
                      <strong>{share.userName ?? share.userEmail}</strong>
                      <span>{share.userEmail}</span>
                    </div>
                    <div className="share-actions">
                      <span>Read</span>
                      <button className="ghost small" type="button" onClick={() => handleRegistryShareRemove(share.id)}>
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {registryShareStatus ? <p className="status">{registryShareStatus}</p> : null}
          </div>
        </div>
      ) : null}
    </aside>
    </div>
  );
}
