import { ChevronDown, Search, Snowflake } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import type { CryoContainer } from "../../types";
import type { CryoQuickFilterId, CryoTrackerController } from "../../hooks/useCryoTrackerData";
import {
  formatContainerOccupancy,
  getContainerCapacity,
  getContainerColor
} from "./cryoContainerUtils";
import WorkspaceSidebarChatAction from "../../components/WorkspaceSidebarChatAction";

type CryoTrackerSidebarProps = {
  cryoTracker: CryoTrackerController;
  compact?: boolean;
  onCloseMobileNav?: () => void;
  onOpenChat: () => void;
};

const CRYO_TREE_GROUPS = [
  {
    id: "storage",
    label: "Storage",
    matches: (container: CryoContainer) => container.type !== "microscope_session" && container.type !== "microscope"
  },
  {
    id: "sessions",
    label: "Sessions",
    matches: (container: CryoContainer) => container.type === "microscope_session"
  },
  {
    id: "microscopes",
    label: "Microscopes",
    matches: (container: CryoContainer) => container.type === "microscope"
  }
] as const;

const QUICK_FILTERS: Array<{ id: CryoQuickFilterId; label: string }> = [
  { id: "storage", label: "Storage map" },
  { id: "made", label: "Made" },
  { id: "clipped", label: "Clipped" },
  { id: "in_facility", label: "In facility" },
  { id: "discarded", label: "Discarded" },
  { id: "needs_metadata", label: "Needs metadata" }
];

function containerIcon(type: CryoContainer["type"]) {
  switch (type) {
    case "dewar":
      return "◎";
    case "puck_cane":
      return "┃";
    case "puck":
      return "◉";
    case "grid_box":
      return "▣";
    case "grid_box_12":
      return "◍";
    case "microscope_session":
      return "◌";
    case "session_load":
      return "⊞";
    case "microscope":
      return "🔬";
    default:
      return "•";
  }
}

function CryoTreeNode(props: {
  cryoTracker: CryoTrackerController;
  container: CryoContainer;
  depth: number;
  collapsedIds: Record<string, boolean>;
  onToggleCollapsed: (containerId: string) => void;
  onCloseMobileNav?: () => void;
}) {
  const { cryoTracker, container, depth, collapsedIds, onToggleCollapsed, onCloseMobileNav } = props;
  const slotOccupant =
    container.parentContainerId && container.slotPosition
      ? cryoTracker.getSlotOccupant(container.parentContainerId, container.slotPosition)
      : null;
  const isRedacted = slotOccupant?.itemKind === "container" && slotOccupant.isVisible === false;
  const childContainers = isRedacted ? [] : cryoTracker.getChildContainers(container.id);
  const subtreeGridCount = cryoTracker.grids.filter((grid) => {
    const chain = cryoTracker.getLocationChain(grid.trackerState?.containerId ?? null);
    return chain.some((entry) => entry.id === container.id);
  }).length;
  const directGridCount = cryoTracker.getSlotOccupants(container.id).filter((occupant) => occupant.itemKind === "grid").length;
  const isActive = cryoTracker.selectedContainerId === container.id;
  const isCollapsed = collapsedIds[container.id] ?? false;
  const puckColor = getContainerColor(container);
  const capacity = getContainerCapacity(container);
  const metaText =
    isRedacted
      ? slotOccupant?.ownerName || "Another user"
      : capacity != null
      ? `${formatContainerOccupancy(container, childContainers.length, directGridCount)} occupied`
      : directGridCount > 0
        ? `${directGridCount} here`
        : subtreeGridCount > 0
          ? `${subtreeGridCount} total`
          : container.type.replace(/_/g, " ");
  const displayName = isRedacted ? "Occupied" : container.name;

  return (
    <>
      <div style={{ display: "flex", alignItems: "stretch" }}>
        <button
          className="cryo-tree-toggle"
          type="button"
          onClick={() => onToggleCollapsed(container.id)}
          disabled={childContainers.length === 0}
          aria-label={isCollapsed ? `Expand ${container.name}` : `Collapse ${container.name}`}
          style={{
            width: 24,
            minWidth: 24,
            border: "none",
            background: "transparent",
            color: "var(--muted)",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
            padding: 0,
            marginLeft: `${8 + depth * 16}px`,
            cursor: childContainers.length > 0 ? "pointer" : "default",
            opacity: childContainers.length > 0 ? 1 : 0.35
          }}
        >
          {childContainers.length > 0 ? (
            <ChevronDown
              size={12}
              style={{
                transform: isCollapsed ? "rotate(-90deg)" : "rotate(0deg)",
                transition: "transform 120ms ease"
              }}
            />
          ) : null}
        </button>
        <button
          className={`entry-row cryo-sidebar-row ${isActive ? "active" : ""}`}
          type="button"
          style={{ paddingLeft: 6, flex: 1 }}
          onClick={() => {
            if (isRedacted) return;
            cryoTracker.handleSelectContainer(container.id);
            onCloseMobileNav?.();
          }}
          disabled={isRedacted}
        >
          <span className="cryo-sidebar-icon" style={puckColor ? { color: puckColor } : undefined}>
            {containerIcon(container.type)}
          </span>
          <span className="entry-title">{displayName}</span>
          <span className="template-row-meta">{metaText}</span>
        </button>
      </div>
      {!isCollapsed && childContainers.map((child) => (
        <CryoTreeNode
          key={child.id}
          cryoTracker={cryoTracker}
          container={child}
          depth={depth + 1}
          collapsedIds={collapsedIds}
          onToggleCollapsed={onToggleCollapsed}
          onCloseMobileNav={onCloseMobileNav}
        />
      ))}
    </>
  );
}

export default function CryoTrackerSidebar({
  cryoTracker,
  compact = false,
  onCloseMobileNav,
  onOpenChat
}: CryoTrackerSidebarProps) {
  const [collapsedIds, setCollapsedIds] = useState<Record<string, boolean>>({});
  const topLevelContainers = cryoTracker.getChildContainers(null);
  const groupedTopLevelContainers = useMemo(
    () =>
      CRYO_TREE_GROUPS.map((group) => ({
        ...group,
        containers: topLevelContainers.filter(group.matches)
      })).filter((group) => group.containers.length > 0),
    [topLevelContainers]
  );
  const containerIds = useMemo(() => new Set(cryoTracker.containers.map((container) => container.id)), [cryoTracker.containers]);

  useEffect(() => {
    setCollapsedIds((current) => {
      const next: Record<string, boolean> = {};
      cryoTracker.containers.forEach((container) => {
        next[container.id] = current[container.id] ?? false;
      });
      const currentKeys = Object.keys(current);
      if (
        currentKeys.length === Object.keys(next).length &&
        currentKeys.every((key) => next[key] === current[key])
      ) {
        return current;
      }
      return next;
    });
  }, [cryoTracker.containers]);

  useEffect(() => {
    const selectedContainerId = cryoTracker.selectedContainerId;
    if (!selectedContainerId || !containerIds.has(selectedContainerId)) return;
    setCollapsedIds((current) => {
      const next = { ...current };
      let changed = false;
      cryoTracker.getLocationChain(selectedContainerId).forEach((container) => {
        if (next[container.id]) {
          next[container.id] = false;
          changed = true;
        }
      });
      return changed ? next : current;
    });
  }, [containerIds, cryoTracker.getLocationChain, cryoTracker.selectedContainerId]);

  const toggleCollapsed = (containerId: string) => {
    setCollapsedIds((current) => ({
      ...current,
      [containerId]: !(current[containerId] ?? false)
    }));
  };

  return (
    <aside className={`sidebar workspace-sidebar-shell ${compact ? "sidebar-compact" : ""}`}>
      <div className="sidebar-header minimal">
        <div className="sidebar-heading">
          <h2>Cryo Tracker</h2>
          {!compact ? <p className="muted">Storage and grid lifecycle</p> : null}
        </div>
      </div>

      <div className="sidebar-toolbar">
        <label className="sidebar-search-input">
          <Search size={14} />
          <input
            type="search"
            placeholder={compact ? "Search..." : "Search grids or containers"}
            value={cryoTracker.searchValue}
            onChange={(event) => cryoTracker.setSearchValue(event.target.value)}
          />
        </label>
      </div>

      <div className="workspace-sidebar-content">
        <div className="sidebar-section">
          <div className="sidebar-section-header">
            <span>Views</span>
          </div>
          {QUICK_FILTERS.map((filter) => (
            <button
              key={filter.id}
              className={`entry-row cryo-filter-row ${cryoTracker.quickFilter === filter.id ? "active" : ""}`}
              type="button"
              onClick={() => {
                cryoTracker.setQuickFilter(filter.id);
                onCloseMobileNav?.();
              }}
            >
              <span className="cryo-filter-icon">
                {filter.id === "storage" ? <Snowflake size={13} /> : null}
              </span>
              <span className="entry-title">{filter.label}</span>
              <span className="template-row-meta">{cryoTracker.quickFilterCounts[filter.id]}</span>
            </button>
          ))}
        </div>

        <div className="sidebar-list tree">
          {topLevelContainers.length === 0 ? (
            <div className="empty">No cryo containers yet.</div>
          ) : (
            <div className="sidebar-section">
              <div className="sidebar-section-header">
                <span>Inventory</span>
              </div>
              {groupedTopLevelContainers.map((group) => (
                <div key={group.id} className="cryo-tree-group">
                  <div className="cryo-tree-group-label">{group.label}</div>
                  {group.containers.map((container) => (
                    <CryoTreeNode
                      key={container.id}
                      cryoTracker={cryoTracker}
                      container={container}
                      depth={0}
                      collapsedIds={collapsedIds}
                      onToggleCollapsed={toggleCollapsed}
                      onCloseMobileNav={onCloseMobileNav}
                    />
                  ))}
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
