import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpDown, Check, Plus, Search } from "lucide-react";
import { useSidebarWidthCompact } from "../hooks/useSidebarWidthCompact";
import type { RegistryItem } from "../types";
import { hasUniverseDisplayableRegistryData } from "../features/universe/universeRegistryItems";
import WorkspaceSidebarChatAction from "./WorkspaceSidebarChatAction";
const UNIVERSE_SORT_MENU_WIDTH = 220;
const UNIVERSE_SORT_MENU_ESTIMATED_HEIGHT = 172;
const MENU_VIEWPORT_PADDING = 10;
const SIDEBAR_MENU_SURFACE_CLASS =
  "sidebar-menu-surface !rounded-xl !border !p-2 !backdrop-blur-none";
const SIDEBAR_MENU_HEADER_CLASS =
  "sidebar-menu-header !grid !gap-1 !border-b !px-2 !pb-2 !pt-1 text-[10px] uppercase tracking-[0.12em]";
const SIDEBAR_MENU_ITEM_CLASS =
  "sidebar-menu-item !grid !w-full !grid-cols-[minmax(0,1fr)_auto] !items-center !gap-2 !rounded-lg !border !border-transparent !bg-transparent !px-2 !py-1.5 !text-left !text-[12px]";
const SIDEBAR_MENU_ITEM_ACTIVE_CLASS = "sidebar-menu-item-active";

type UniverseSortMode = "name-asc" | "name-desc";
type UniverseOwnershipScope = "all" | "mine";
export type UniverseSidebarSelection = {
  id: string;
  registryId: number;
  item: RegistryItem;
};
type UniverseSidebarProteinRow = UniverseSidebarSelection & {
  label: string;
  detail: string;
  createdByUserId?: number | null;
};
type UniverseSidebarGroup = {
  key: string;
  label: string;
  detail: string;
  item: RegistryItem;
  rows: UniverseSidebarProteinRow[];
};

function getClampedMenuPosition(
  x: number,
  y: number,
  width: number,
  estimatedHeight: number,
  containerRect?: DOMRect | null
) {
  if (typeof window === "undefined") {
    return { left: x, top: y };
  }

  const viewportMinLeft = MENU_VIEWPORT_PADDING;
  const viewportMaxLeft = Math.max(MENU_VIEWPORT_PADDING, window.innerWidth - width - MENU_VIEWPORT_PADDING);
  const viewportMinTop = MENU_VIEWPORT_PADDING;
  const viewportMaxTop = Math.max(MENU_VIEWPORT_PADDING, window.innerHeight - estimatedHeight - MENU_VIEWPORT_PADDING);

  let minLeft = viewportMinLeft;
  let maxLeft = viewportMaxLeft;
  let minTop = viewportMinTop;
  let maxTop = viewportMaxTop;

  if (containerRect) {
    const containerMinLeft = containerRect.left + MENU_VIEWPORT_PADDING;
    const containerMaxLeft = containerRect.right - width - MENU_VIEWPORT_PADDING;
    if (containerMaxLeft >= containerMinLeft) {
      minLeft = Math.max(minLeft, containerMinLeft);
      maxLeft = Math.min(maxLeft, containerMaxLeft);
    }
    const containerMinTop = containerRect.top + MENU_VIEWPORT_PADDING;
    const containerMaxTop = containerRect.bottom - estimatedHeight - MENU_VIEWPORT_PADDING;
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

function getAnchorMenuPosition(
  anchor: HTMLElement | null,
  width: number,
  estimatedHeight: number,
  containerRect?: DOMRect | null
) {
  if (!anchor) return null;
  const rect = anchor.getBoundingClientRect();
  return getClampedMenuPosition(rect.left, rect.bottom + 6, width, estimatedHeight, containerRect);
}

type UniverseSidebarProps = {
  registryItems: RegistryItem[];
  activeId: string | null;
  onSelect: (selection: UniverseSidebarSelection) => void;
  onOpenRegistryCreate?: () => void;
  onOpenRegistry?: () => void;
  currentUserId?: number | null;
  isAdmin?: boolean;
  compact?: boolean;
  onOpenChat: () => void;
};

function normalizeProteinLabel(value: unknown, fallback: string) {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function hasProteinEvidence(value: unknown) {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  const sequence = typeof record.sequenceAA === "string" ? record.sequenceAA.replace(/\s+/g, "") : "";
  const cleavedSequence = typeof record.cleavedSequence === "string" ? record.cleavedSequence.replace(/\s+/g, "") : "";
  const length = typeof record.sequenceLength === "number" && Number.isFinite(record.sequenceLength) && record.sequenceLength > 0;
  const cleavedLength =
    typeof record.cleavedSequenceLength === "number" &&
    Number.isFinite(record.cleavedSequenceLength) &&
    record.cleavedSequenceLength > 0;
  const uniprotId = typeof record.uniprotId === "string" && record.uniprotId.trim();
  return Boolean(sequence || cleavedSequence || length || cleavedLength || uniprotId);
}

function getSharedProteinDetail(item: RegistryItem) {
  const metadata = item.metadata ?? {};
  const sharedUniProt = typeof metadata.uniprotId === "string" && metadata.uniprotId.trim() ? metadata.uniprotId.trim() : "";
  return sharedUniProt;
}

function buildUniverseSidebarGroups(registryItems: RegistryItem[]) {
  const groups: UniverseSidebarGroup[] = [];

  registryItems.forEach((item) => {
    if (!hasUniverseDisplayableRegistryData(item)) return;
    const metadata = item.metadata ?? {};

    if (item.kind === "Protein preparation") {
      const complexMembers = Array.isArray(metadata.complexMembers)
        ? (metadata.complexMembers as Array<Record<string, unknown>>)
        : [];
      const rows = complexMembers
        .map((member, index): UniverseSidebarProteinRow | null => {
          const sharedEvidence = hasProteinEvidence(metadata);
          if (!hasProteinEvidence(member) && !sharedEvidence) return null;
          const memberName = normalizeProteinLabel(member.name, `Subunit ${index + 1}`);
          const uniprotId =
            typeof member.uniprotId === "string" && member.uniprotId.trim()
              ? member.uniprotId.trim()
              : typeof metadata.uniprotId === "string" && metadata.uniprotId.trim()
                ? metadata.uniprotId.trim()
                : "";
          return {
            id: `protein-${item.id}-member-${index}`,
            registryId: item.id,
            item,
            label: memberName,
            detail: uniprotId,
            createdByUserId: item.createdByUserId
          };
        })
        .filter((row): row is UniverseSidebarProteinRow => Boolean(row));

      if (rows.length === 0 && hasProteinEvidence(metadata)) {
        rows.push({
          id: `protein-${item.id}`,
          registryId: item.id,
          item,
          label: normalizeProteinLabel(metadata.proteinName, item.name),
          detail: getSharedProteinDetail(item),
          createdByUserId: item.createdByUserId
        });
      }

      if (rows.length > 0) {
        groups.push({
          key: `protein-${item.id}`,
          label: item.name?.trim() || `Protein prep #${item.id}`,
          detail: "",
          item,
          rows
        });
      }
    }
  });

  return groups;
}

export default function UniverseSidebar({
  registryItems,
  activeId,
  onSelect,
  onOpenRegistryCreate,
  onOpenRegistry,
  currentUserId = null,
  isAdmin = false,
  compact = false,
  onOpenChat
}: UniverseSidebarProps) {
  const sidebarRef = useRef<HTMLElement | null>(null);
  const sortButtonRef = useRef<HTMLButtonElement | null>(null);
  const [searchValue, setSearchValue] = useState("");
  const [sortMode, setSortMode] = useState<UniverseSortMode>("name-asc");
  const [ownershipScope, setOwnershipScope] = useState<UniverseOwnershipScope>("mine");
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const sidebarToolbarCompact = useSidebarWidthCompact(sidebarRef, 290);

  useEffect(() => {
    const closeMenus = () => {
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

  const proteinGroups = useMemo(
    () => buildUniverseSidebarGroups(registryItems),
    [registryItems]
  );

  const normalizedSearch = searchValue.trim().toLowerCase();

  const filteredItems = useMemo(() => {
    const effectiveScope = isAdmin ? ownershipScope : "mine";
    const ownershipFiltered =
      effectiveScope === "mine" && currentUserId != null
        ? proteinGroups.filter((group) => group.rows.some((row) => row.createdByUserId === currentUserId))
        : proteinGroups;
    if (!normalizedSearch) return ownershipFiltered;
    return ownershipFiltered
      .map((group) => {
        const groupMatch =
          group.label.toLowerCase().includes(normalizedSearch) ||
          group.detail.toLowerCase().includes(normalizedSearch) ||
          (group.item.description ?? "").toLowerCase().includes(normalizedSearch);
        const rows = group.rows.filter(
          (row) =>
            groupMatch ||
            row.label.toLowerCase().includes(normalizedSearch) ||
            row.detail.toLowerCase().includes(normalizedSearch)
        );
        return { ...group, rows };
      })
      .filter((group) => group.rows.length > 0);
  }, [currentUserId, isAdmin, ownershipScope, proteinGroups, normalizedSearch]);

  const sortedItems = useMemo(() => {
    const items = [...filteredItems].sort((a, b) => a.label.localeCompare(b.label));
    if (sortMode === "name-desc") {
      items.reverse();
    }
    return items;
  }, [filteredItems, sortMode]);

  const groupedItems = useMemo<UniverseSidebarGroup[]>(() => sortedItems, [sortedItems]);

  const sidebarBounds = sidebarRef.current?.getBoundingClientRect() ?? null;
  const sortMenuPosition = sortMenuOpen
    ? getAnchorMenuPosition(sortButtonRef.current, UNIVERSE_SORT_MENU_WIDTH, UNIVERSE_SORT_MENU_ESTIMATED_HEIGHT, sidebarBounds)
    : null;

  return (
    <aside ref={sidebarRef} className={`sidebar workspace-sidebar-shell ${compact ? "sidebar-compact" : ""}`}>
      <div className="sidebar-header minimal">
        <div className="sidebar-heading">
          <h2>Universe</h2>
          {!compact ? <p className="muted">Proteins and structures</p> : null}
        </div>
      </div>

      <div className="sidebar-toolbar">
        <label className="sidebar-search-input">
          <Search size={14} />
          <input
            type="search"
            placeholder={compact ? "Search..." : "Search proteins"}
            value={searchValue}
            onChange={(event) => setSearchValue(event.target.value)}
          />
        </label>
        <div className="sidebar-toolbar-actions sidebar-toolbar-actions-double">
          {onOpenRegistryCreate ? (
            <button
              className="sidebar-toolbar-button"
              type="button"
              onClick={onOpenRegistryCreate}
              aria-label="Create registry entry"
              title="Create registry entry"
            >
              <Plus size={14} />
              {!sidebarToolbarCompact ? <span className="sidebar-toolbar-label">Registry</span> : null}
            </button>
          ) : null}
          <button
            ref={sortButtonRef}
            className={`sidebar-toolbar-button${sortMenuOpen ? " active" : ""}`}
            type="button"
            aria-label="Sort universe entries"
            title="Sort universe entries"
            onClick={(event) => {
              event.stopPropagation();
              setSortMenuOpen((previous) => !previous);
            }}
          >
            <ArrowUpDown size={14} />
            {!sidebarToolbarCompact ? <span className="sidebar-toolbar-label">Sort</span> : null}
          </button>
        </div>
      </div>

      {sortMenuOpen ? (
        <div
          className={`context-menu sidebar-control-menu ${SIDEBAR_MENU_SURFACE_CLASS}`}
          style={
            sortMenuPosition
              ? { left: sortMenuPosition.left, top: sortMenuPosition.top }
              : { left: sidebarBounds?.left ?? 0, top: sidebarBounds?.top ?? 0 }
          }
          onClick={(event) => event.stopPropagation()}
        >
          <div className={SIDEBAR_MENU_HEADER_CLASS}>
            <span>Sort</span>
            <strong>{sortMode === "name-asc" ? "Name A-Z" : "Name Z-A"}</strong>
          </div>
          <div className="sidebar-control-section gap-2">
            {isAdmin ? (
              <>
                <div className="sidebar-control-section-header">
                  <span>Scope</span>
                </div>
                <div className="sidebar-option-list gap-2">
                  {([
                    { value: "mine", label: "Only my entries" },
                    { value: "all", label: "All entries" }
                  ] as const).map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      className={`${SIDEBAR_MENU_ITEM_CLASS}${ownershipScope === option.value ? ` ${SIDEBAR_MENU_ITEM_ACTIVE_CLASS}` : ""}`}
                      onClick={() => setOwnershipScope(option.value)}
                    >
                      <span>{option.label}</span>
                      {ownershipScope === option.value ? <Check size={14} /> : null}
                    </button>
                  ))}
                </div>
              </>
            ) : null}
          </div>
          <div className="sidebar-control-section gap-2">
            <div className="sidebar-control-section-header">
              <span>Order</span>
            </div>
            <div className="sidebar-option-list gap-2">
              {([
                { value: "name-asc", label: "Name A-Z" },
                { value: "name-desc", label: "Name Z-A" }
              ] as const).map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={`${SIDEBAR_MENU_ITEM_CLASS}${sortMode === option.value ? ` ${SIDEBAR_MENU_ITEM_ACTIVE_CLASS}` : ""}`}
                  onClick={() => {
                    setSortMode(option.value);
                    setSortMenuOpen(false);
                  }}
                >
                  <span>{option.label}</span>
                  {sortMode === option.value ? <Check size={14} /> : null}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      <div className="workspace-sidebar-content">
        <div className="sidebar-list tree">
          {groupedItems.length === 0 ? (
            <div className="empty">No proteins yet.</div>
          ) : (
            <div className="sidebar-section">
              <div className="sidebar-section-header">
                <span>Proteins</span>
              </div>
              {groupedItems.map((group) => (
                <div key={`universe-group-${group.key}`} className="universe-sidebar-group">
                  {group.rows.length === 1 ? (
                    <button
                      className={`entry-row ${activeId === group.rows[0].id ? "active" : ""}`}
                      type="button"
                      onClick={() => onSelect(group.rows[0])}
                    >
                      <span className="entry-title">{group.rows[0].label}</span>
                      {group.rows[0].detail ? <span className="template-row-meta">{group.rows[0].detail}</span> : null}
                    </button>
                  ) : (
                    <>
                      <div className="entry-row universe-sidebar-parent-row" aria-hidden="true">
                        <span className="entry-title">{group.label}</span>
                      </div>
                      <div className="universe-sidebar-children">
                        {group.rows.map((row) => (
                          <button
                            key={row.id}
                            className={`entry-row universe-sidebar-child-row ${activeId === row.id ? "active" : ""}`}
                            type="button"
                            onClick={() => onSelect(row)}
                          >
                            <span className="entry-title">{row.label}</span>
                            {row.detail ? <span className="template-row-meta">{row.detail}</span> : null}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      <WorkspaceSidebarChatAction compact={compact} onOpen={onOpenChat} />
    </aside>
  );
}
