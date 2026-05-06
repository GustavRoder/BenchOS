import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronRight,
  Clock3,
  Folder,
  FolderOpen,
  FolderPlus,
  Hash,
  Pin,
  Search,
  SlidersHorizontal
} from "lucide-react";
import { fetchEntryTags } from "../api";
import { useSidebarWidthCompact } from "../hooks/useSidebarWidthCompact";
import { Entry, NotebookFolder, User } from "../types";
import {
  collectAvailableEntryTags,
  countAppliedSidebarFilters,
  getSortOptionLabel,
  isSortOption,
  SORT_OPTIONS,
  sortEntries,
  type SortOption
} from "./sidebarUtils";

type SidebarProps = {
  entries: Entry[];
  users: User[];
  folders: NotebookFolder[];
  notebookRootPath: string;
  notebookTemplatesRootPath: string;
  notebookTemplatesSharedRootPath: string;
  currentUser: User | null;
  activeId: number | null;
  onSelect: (entry: Entry) => void;
  onCreateFolder: (name: string, parentPath?: string) => Promise<string | void>;
  onUpdateFolder: (path: string, updates: { newName?: string; newParentPath?: string }) => Promise<string | void>;
  onDeleteFolder: (path: string) => Promise<boolean>;
  onMoveEntries: (entryIds: number[], folderPath: string) => Promise<string | void>;
  onShareEntry: (entry: Entry) => void | Promise<void>;
  onDeleteEntries: (entryIds: number[]) => Promise<void>;
  filters: {
    q: string;
    project: string;
    tag: string;
    from: string;
    to: string;
  };
  onFilterChange: (filters: SidebarProps["filters"]) => void;
  focusedFolderPath: string | null;
  onFocusedFolderPathChange: (path: string | null) => void;
  compact?: boolean;
  footer?: ReactNode;
};

type FolderNode = {
  path: string;
  name: string;
  ownerUserId: number | null;
  children: Set<string>;
  entries: Entry[];
  subtreeEntryCount: number;
};

type FolderContextMenu = {
  x: number;
  y: number;
  path: string;
  name: string;
};

type EntryContextMenu = {
  x: number;
  y: number;
  entryIds: number[];
  label: string;
};

type SidebarMarqueeSelection = {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  additive: boolean;
  baselineSelection: number[];
};

type NotebookOwnershipScope = "mine" | "all";

type FolderTreeNodeProps = {
  path: string;
  visibleTreeRootPath: string;
  notebookRootPath: string;
  notebookTemplatesRootPath: string;
  notebookTemplatesSharedRootPath: string;
  nodes: Map<string, FolderNode>;
  openFolders: Record<string, boolean>;
  dropTargetPath: string | null;
  canManageFolder: (path: string, ownerUserId: number | null) => boolean;
  currentUserId: number | null;
  ownershipScope: NotebookOwnershipScope;
  onToggleFolder: (path: string) => void;
  onFolderDoubleClick: (path: string) => void;
  onFolderContextMenu: (event: React.MouseEvent, path: string) => void;
  onFolderDragStart: (event: React.DragEvent, path: string) => void;
  onFolderDrop: (targetPath: string, event: React.DragEvent) => void;
  onFolderDragOver: (targetPath: string, event: React.DragEvent) => void;
  onFolderDragLeave: (targetPath: string) => void;
  onEntryDragStart: (event: React.DragEvent, entryId: number) => void;
  onEntryDragEnd: () => void;
  onEntryMouseDown: (entry: Entry, event: React.MouseEvent<HTMLButtonElement>) => void;
  onEntryContextMenu: (entry: Entry, event: React.MouseEvent<HTMLButtonElement>) => void;
  selectedEntryIdSet: Set<number>;
  onEntryActivate: (entry: Entry, event: React.MouseEvent<HTMLButtonElement>) => void;
  activeId: number | null;
  compact: boolean;
  pinnedIds: number[];
  onTogglePin: (entryId: number) => void;
};

type SidebarEntryRowProps = {
  entry: Entry;
  compact: boolean;
  active: boolean;
  selected: boolean;
  pinned: boolean;
  draggable?: boolean;
  onMouseDown?: (event: React.MouseEvent<HTMLButtonElement>) => void;
  onContextMenu?: (event: React.MouseEvent<HTMLButtonElement>) => void;
  onDragStart?: (event: React.DragEvent) => void;
  onDragEnd?: (event: React.DragEvent) => void;
  onActivate: (entry: Entry, event: React.MouseEvent<HTMLButtonElement>) => void;
  onTogglePin: (entryId: number) => void;
};

const RECENT_LIMIT = 12;
const DND_NOTEBOOK_MIME = "application/x-labbook-dnd";
const DND_FOLDER_MIME = "application/x-labbook-folder";
const DND_ENTRY_MIME = "application/x-labbook-entry";
const DND_ENTRIES_MIME = "application/x-labbook-entries";
const SIDEBAR_ENTRY_CONTEXT_MENU_WIDTH = 176;
const SIDEBAR_ENTRY_CONTEXT_MENU_ESTIMATED_HEIGHT = 238;
const SIDEBAR_FOLDER_CONTEXT_MENU_WIDTH = 196;
const SIDEBAR_FOLDER_CONTEXT_MENU_ESTIMATED_HEIGHT = 190;
const SIDEBAR_FILTER_MENU_WIDTH = 336;
const SIDEBAR_FILTER_MENU_ESTIMATED_HEIGHT = 520;
const SIDEBAR_SORT_MENU_WIDTH = 240;
const SIDEBAR_SORT_MENU_ESTIMATED_HEIGHT = 280;
const SIDEBAR_TOOLBAR_COMPACT_WIDTH = 290;
const CONTEXT_MENU_VIEWPORT_PADDING = 10;
const CONTEXT_MENU_CURSOR_OFFSET = 6;
const SIDEBAR_MENU_SURFACE_CLASS =
  "sidebar-menu-surface !rounded-xl !border !p-2 !backdrop-blur-none";
const SIDEBAR_MENU_HEADER_CLASS =
  "sidebar-menu-header !grid !gap-1 !border-b !px-2 !pb-2 !pt-1 text-[10px] uppercase tracking-[0.12em]";
const SIDEBAR_MENU_ITEM_CLASS =
  "sidebar-menu-item !grid !w-full !grid-cols-[minmax(0,1fr)_auto] !items-center !gap-2 !rounded-lg !border !border-transparent !bg-transparent !px-2 !py-1.5 !text-left !text-[12px]";
const SIDEBAR_MENU_ITEM_ACTIVE_CLASS = "sidebar-menu-item-active";
const SIDEBAR_CONTEXT_BUTTON_CLASS =
  "sidebar-context-button !w-full !justify-start !rounded-lg !border !border-transparent !bg-transparent !px-3 !py-1.5 !text-left !text-[12px] disabled:!opacity-40";
const SIDEBAR_MENU_CLEAR_BUTTON_CLASS =
  "sidebar-menu-clear-button !w-auto !rounded-full !border !px-2 !py-1 !text-[10px]";

function sanitizePathSegment(value: string, fallback = "") {
  const sanitized = value
    .replace(/[\\/]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return sanitized || fallback;
}

function splitPathSegments(path: string) {
  return path
    .split("/")
    .map((segment) => sanitizePathSegment(segment))
    .filter(Boolean);
}

function joinPathSegments(segments: string[]) {
  return segments
    .map((segment) => sanitizePathSegment(segment))
    .filter(Boolean)
    .join("/");
}

function parentPathOf(path: string) {
  const segments = splitPathSegments(path);
  if (segments.length <= 1) return null;
  return joinPathSegments(segments.slice(0, -1));
}

function isSameOrChildPath(path: string, parentPath: string) {
  const pathLower = path.toLowerCase();
  const parentLower = parentPath.toLowerCase();
  return pathLower === parentLower || pathLower.startsWith(`${parentLower}/`);
}

function dataTransferHasType(dataTransfer: DataTransfer, type: string) {
  const types = dataTransfer.types;
  if (!types) return false;
  const candidate = types as unknown as { includes?: (value: string) => boolean; contains?: (value: string) => boolean };
  if (typeof candidate.includes === "function") {
    return candidate.includes(type);
  }
  if (typeof candidate.contains === "function") {
    return candidate.contains(type);
  }
  for (let index = 0; index < types.length; index += 1) {
    if (types[index] === type) return true;
  }
  return false;
}

function getClampedMenuPosition(
  x: number,
  y: number,
  width: number,
  estimatedHeight: number,
  containerRect?: { left: number; right: number; top: number; bottom: number } | null
) {
  if (typeof window === "undefined") {
    return { left: x, top: y };
  }
  const viewportMinLeft = CONTEXT_MENU_VIEWPORT_PADDING;
  const viewportMaxLeft = Math.max(
    CONTEXT_MENU_VIEWPORT_PADDING,
    window.innerWidth - width - CONTEXT_MENU_VIEWPORT_PADDING
  );
  const viewportMinTop = CONTEXT_MENU_VIEWPORT_PADDING;
  const viewportMaxTop = Math.max(
    CONTEXT_MENU_VIEWPORT_PADDING,
    window.innerHeight - estimatedHeight - CONTEXT_MENU_VIEWPORT_PADDING
  );

  let minLeft = viewportMinLeft;
  let maxLeft = viewportMaxLeft;
  let minTop = viewportMinTop;
  let maxTop = viewportMaxTop;

  if (containerRect) {
    const containerMinLeft = containerRect.left + CONTEXT_MENU_VIEWPORT_PADDING;
    const containerMaxLeft = containerRect.right - width - CONTEXT_MENU_VIEWPORT_PADDING;
    if (containerMaxLeft >= containerMinLeft) {
      minLeft = Math.max(minLeft, containerMinLeft);
      maxLeft = Math.min(maxLeft, containerMaxLeft);
    }
    const containerMinTop = containerRect.top + CONTEXT_MENU_VIEWPORT_PADDING;
    const containerMaxTop = containerRect.bottom - estimatedHeight - CONTEXT_MENU_VIEWPORT_PADDING;
    if (containerMaxTop >= containerMinTop) {
      minTop = Math.max(minTop, containerMinTop);
      maxTop = Math.min(maxTop, containerMaxTop);
    }
  }

  const preferredLeft =
    containerRect && x + CONTEXT_MENU_CURSOR_OFFSET + width > containerRect.right - CONTEXT_MENU_VIEWPORT_PADDING
      ? x - width - CONTEXT_MENU_CURSOR_OFFSET
      : x + CONTEXT_MENU_CURSOR_OFFSET;

  return {
    left: Math.min(Math.max(preferredLeft, minLeft), maxLeft),
    top: Math.min(Math.max(y, minTop), maxTop)
  };
}

function getAnchorMenuPosition(
  anchor: HTMLElement | null,
  width: number,
  estimatedHeight: number,
  containerRect?: { left: number; right: number; top: number; bottom: number } | null
) {
  if (!anchor) return null;
  const rect = anchor.getBoundingClientRect();
  return getClampedMenuPosition(rect.left, rect.bottom + 6, width, estimatedHeight, containerRect);
}

function userFolderFallback(user: User, notebookRootPath: string) {
  const firstName = sanitizePathSegment(user.name.split(/\s+/)[0] ?? "", `User ${user.id}`);
  return joinPathSegments([notebookRootPath, firstName]);
}

function templateUserFolderFallback(user: User, notebookTemplatesRootPath: string) {
  const firstName = sanitizePathSegment(user.name.split(/\s+/)[0] ?? "", `User ${user.id}`);
  return joinPathSegments([...splitPathSegments(notebookTemplatesRootPath), firstName]);
}

function isNotebookUserRootPath(path: string, notebookRootPath: string, notebookTemplatesRootPath: string) {
  const normalized = joinPathSegments(splitPathSegments(path));
  if (!normalized) return false;
  if (!isSameOrChildPath(normalized, notebookRootPath)) return false;
  if (isSameOrChildPath(normalized, notebookTemplatesRootPath)) return false;
  return splitPathSegments(normalized).length >= 2;
}

function stripLeadingUnfiledSegment(segments: string[]) {
  if (segments[0]?.toLowerCase() === "unfiled") {
    return segments.slice(1);
  }
  return segments;
}

function normalizeEntryFolderPathForOwner(
  entry: Entry,
  ownerRootByUserId: Map<number, string>,
  userById: Map<number, User>,
  notebookRootPath: string,
  notebookTemplatesRootPath: string
) {
  const ownerUser = entry.createdByUserId != null ? userById.get(entry.createdByUserId) ?? null : null;
  const resolvedOwnerRoot =
    (entry.createdByUserId != null ? ownerRootByUserId.get(entry.createdByUserId) : undefined) ?? null;
  const ownerRoot =
    resolvedOwnerRoot && !isSameOrChildPath(resolvedOwnerRoot, notebookTemplatesRootPath)
      ? resolvedOwnerRoot
      : ownerUser
        ? userFolderFallback(ownerUser, notebookRootPath)
        : joinPathSegments([notebookRootPath, "Shared"]);
  const ownerRootSegments = splitPathSegments(ownerRoot);
  const ownerRootLower = ownerRoot.toLowerCase();
  const templatesRootLower = notebookTemplatesRootPath.toLowerCase();
  const rawSegments = splitPathSegments(entry.project ?? "");
  if (rawSegments.length === 0) {
    return ownerRoot;
  }
  const normalizedRaw = joinPathSegments(rawSegments);
  const normalizedRawLower = normalizedRaw.toLowerCase();
  if (normalizedRawLower === templatesRootLower || normalizedRawLower.startsWith(`${templatesRootLower}/`)) {
    return normalizedRaw;
  }
  if (rawSegments[0]?.toLowerCase() === "templates") {
    return joinPathSegments([notebookRootPath, ...rawSegments]);
  }
  if (normalizedRawLower === ownerRootLower || normalizedRawLower.startsWith(`${ownerRootLower}/`)) {
    const ownerRelative = stripLeadingUnfiledSegment(rawSegments.slice(ownerRootSegments.length));
    return joinPathSegments([...ownerRootSegments, ...ownerRelative]) || ownerRoot;
  }
  if (rawSegments[0]?.toLowerCase() === notebookRootPath.toLowerCase()) {
    const suffix = rawSegments.slice(1);
    if (suffix.length === 0) return ownerRoot;
    if (suffix[0]?.toLowerCase() === ownerRootSegments[1]?.toLowerCase()) {
      const ownerRelative = stripLeadingUnfiledSegment(suffix.slice(1));
      return joinPathSegments([notebookRootPath, ownerRootSegments[1], ...ownerRelative]) || ownerRoot;
    }
    const mappedRelative = stripLeadingUnfiledSegment(suffix);
    return joinPathSegments([...ownerRootSegments, ...mappedRelative]) || ownerRoot;
  }
  if (rawSegments[0]?.toLowerCase() === ownerRootSegments[1]?.toLowerCase()) {
    const ownerRelative = stripLeadingUnfiledSegment(rawSegments.slice(1));
    return joinPathSegments([notebookRootPath, ownerRootSegments[1], ...ownerRelative]) || ownerRoot;
  }
  const mappedRelative = stripLeadingUnfiledSegment(rawSegments);
  return joinPathSegments([...ownerRootSegments, ...mappedRelative]) || ownerRoot;
}

export default function Sidebar({
  entries,
  users,
  folders,
  notebookRootPath,
  notebookTemplatesRootPath,
  notebookTemplatesSharedRootPath,
  currentUser,
  activeId,
  onSelect,
  onCreateFolder,
  onUpdateFolder,
  onDeleteFolder,
  onMoveEntries,
  onShareEntry,
  onDeleteEntries,
  filters,
  onFilterChange,
  focusedFolderPath,
  onFocusedFolderPathChange,
  compact = false,
  footer
}: SidebarProps) {
  const [sortValue, setSortValue] = useState<SortOption>(() => {
    try {
      const stored = localStorage.getItem("labbook.entrySort");
      return isSortOption(stored) ? stored : "updated_desc";
    } catch {
      return "updated_desc";
    }
  });
  const sidebarRef = useRef<HTMLElement | null>(null);
  const sidebarListRef = useRef<HTMLDivElement | null>(null);
  const filterButtonRef = useRef<HTMLButtonElement | null>(null);
  const sortButtonRef = useRef<HTMLButtonElement | null>(null);
  const marqueeSelectionRef = useRef<SidebarMarqueeSelection | null>(null);
  const [contextMenu, setContextMenu] = useState<FolderContextMenu | null>(null);
  const [entryContextMenu, setEntryContextMenu] = useState<EntryContextMenu | null>(null);
  const [dropTargetPath, setDropTargetPath] = useState<string | null>(null);
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [ownershipScope, setOwnershipScope] = useState<NotebookOwnershipScope>("mine");
  const [entryTagSeeds, setEntryTagSeeds] = useState<string[]>([]);
  const [folderCreatorOpen, setFolderCreatorOpen] = useState(false);
  const [folderCreatorParentPath, setFolderCreatorParentPath] = useState("");
  const [folderCreatorName, setFolderCreatorName] = useState("");
  const [folderCreatorQuery, setFolderCreatorQuery] = useState("");
  const [folderCreateBusy, setFolderCreateBusy] = useState(false);
  const [pinnedIds, setPinnedIds] = useState<number[]>(() => {
    try {
      const raw = localStorage.getItem("labbook.pinnedEntries");
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .map((value) => Number(value))
        .filter((value) => Number.isFinite(value));
    } catch {
      return [];
    }
  });
  const [recentIds, setRecentIds] = useState<number[]>(() => {
    try {
      const raw = localStorage.getItem("labbook.recentEntries");
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .map((value) => Number(value))
        .filter((value) => Number.isFinite(value));
    } catch {
      return [];
    }
  });
  const [recentSectionOpen, setRecentSectionOpen] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem("labbook.recentSectionOpen");
      if (raw == null) return true;
      return raw !== "false";
    } catch {
      return true;
    }
  });
  const [openFolders, setOpenFolders] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem("labbook.openFolders");
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return {};
      const normalized: Record<string, boolean> = {};
      Object.entries(parsed as Record<string, unknown>).forEach(([key, value]) => {
        normalized[key] = Boolean(value);
      });
      return normalized;
    } catch {
      return {};
    }
  });
  const [selectedEntryIds, setSelectedEntryIds] = useState<number[]>([]);
  const [selectionAnchorId, setSelectionAnchorId] = useState<number | null>(null);
  const [marqueeSelection, setMarqueeSelection] = useState<SidebarMarqueeSelection | null>(null);
  const [dragBadge, setDragBadge] = useState<{ count: number; x: number; y: number } | null>(null);
  const sidebarToolbarCompact = useSidebarWidthCompact(sidebarRef, SIDEBAR_TOOLBAR_COMPACT_WIDTH);
  const effectiveOwnershipScope = currentUser?.role === "admin" ? ownershipScope : "all";

  const visibleEntries = useMemo(
    () =>
      effectiveOwnershipScope === "mine" && currentUser
        ? entries.filter((entry) => entry.createdByUserId === currentUser.id)
        : entries,
    [currentUser, effectiveOwnershipScope, entries]
  );

  const entriesById = useMemo(() => {
    const map = new Map<number, Entry>();
    visibleEntries.forEach((entry) => map.set(entry.id, entry));
    return map;
  }, [visibleEntries]);

  const sortedEntries = useMemo(() => sortEntries(visibleEntries, sortValue), [sortValue, visibleEntries]);
  const selectableEntryIds = useMemo(() => sortedEntries.map((entry) => entry.id), [sortedEntries]);
  const entryIndexById = useMemo(() => {
    const map = new Map<number, number>();
    selectableEntryIds.forEach((entryId, index) => {
      map.set(entryId, index);
    });
    return map;
  }, [selectableEntryIds]);
  const selectedEntryIdSet = useMemo(() => new Set(selectedEntryIds), [selectedEntryIds]);

  const ownerRootByUserId = useMemo(() => {
    const map = new Map<number, string>();
    folders
      .filter((folder): folder is NotebookFolder & { ownerUserId: number } => folder.ownerUserId != null)
      .filter((folder) => isNotebookUserRootPath(folder.path, notebookRootPath, notebookTemplatesRootPath))
      .sort((a, b) => {
        const depthDiff = splitPathSegments(a.path).length - splitPathSegments(b.path).length;
        if (depthDiff !== 0) return depthDiff;
        return a.path.localeCompare(b.path);
      })
      .forEach((folder) => {
        if (!map.has(folder.ownerUserId)) {
          map.set(folder.ownerUserId, folder.path);
        }
      });
    return map;
  }, [folders, notebookRootPath, notebookTemplatesRootPath]);

  const userById = useMemo(() => {
    const map = new Map<number, User>();
    users.forEach((item) => map.set(item.id, item));
    return map;
  }, [users]);

  const currentUserRoot = useMemo(() => {
    if (!currentUser) return null;
    const resolvedRoot = ownerRootByUserId.get(currentUser.id);
    if (resolvedRoot && !isSameOrChildPath(resolvedRoot, notebookTemplatesRootPath)) {
      return resolvedRoot;
    }
    return userFolderFallback(currentUser, notebookRootPath);
  }, [currentUser, ownerRootByUserId, notebookRootPath, notebookTemplatesRootPath]);

  const currentUserTemplateRoot = useMemo(() => {
    if (!currentUser) return null;
    const resolvedTemplateRoot = joinPathSegments(splitPathSegments(templateUserFolderFallback(currentUser, notebookTemplatesRootPath)));
    return resolvedTemplateRoot || null;
  }, [currentUser, notebookTemplatesRootPath]);

  const tree = useMemo(() => {
    const folderPaths = new Set<string>();
    const folderOwnerByPath = new Map<string, number | null>();
    folderPaths.add(notebookRootPath);
    folderOwnerByPath.set(notebookRootPath, null);
    folderPaths.add(notebookTemplatesRootPath);
    folderOwnerByPath.set(notebookTemplatesRootPath, null);
    folderPaths.add(notebookTemplatesSharedRootPath);
    folderOwnerByPath.set(notebookTemplatesSharedRootPath, null);

    folders.forEach((folder) => {
      const normalized = joinPathSegments(splitPathSegments(folder.path));
      if (!normalized) return;
      folderPaths.add(normalized);
      if (folder.ownerUserId != null) {
        folderOwnerByPath.set(normalized, folder.ownerUserId);
      }
    });

    users.forEach((user) => {
      const userRoot = ownerRootByUserId.get(user.id) ?? userFolderFallback(user, notebookRootPath);
      folderPaths.add(userRoot);
      folderOwnerByPath.set(userRoot, user.id);
    });
    if (currentUser) {
      const currentTemplateRoot = templateUserFolderFallback(currentUser, notebookTemplatesRootPath);
      folderPaths.add(currentTemplateRoot);
      folderOwnerByPath.set(currentTemplateRoot, currentUser.id);
    }

    const nodes = new Map<string, FolderNode>();
    const ensureNode = (path: string, ownerUserId: number | null) => {
      const existing = nodes.get(path);
      if (existing) {
        if (existing.ownerUserId == null && ownerUserId != null) {
          existing.ownerUserId = ownerUserId;
        }
        return existing;
      }
      const segments = splitPathSegments(path);
      const node: FolderNode = {
        path,
        name: segments[segments.length - 1] ?? path,
        ownerUserId,
        children: new Set<string>(),
        entries: [],
        subtreeEntryCount: 0
      };
      nodes.set(path, node);
      return node;
    };

    folderPaths.forEach((path) => {
      const segments = splitPathSegments(path);
      if (segments.length === 0) return;
      const explicitOwner = folderOwnerByPath.get(path) ?? null;
      for (let depth = 1; depth <= segments.length; depth += 1) {
        const currentPath = joinPathSegments(segments.slice(0, depth));
        const ownerAtDepth = depth >= 2 ? explicitOwner : null;
        ensureNode(currentPath, ownerAtDepth);
        if (depth > 1) {
          const parentPath = joinPathSegments(segments.slice(0, depth - 1));
          ensureNode(parentPath, depth - 1 >= 2 ? explicitOwner : null).children.add(currentPath);
        }
      }
    });

    sortedEntries.forEach((entry) => {
      const folderPath = normalizeEntryFolderPathForOwner(
        entry,
        ownerRootByUserId,
        userById,
        notebookRootPath,
        notebookTemplatesRootPath
      );
      const segments = splitPathSegments(folderPath);
      const ownerUserId = entry.createdByUserId ?? null;
      for (let depth = 1; depth <= segments.length; depth += 1) {
        const currentPath = joinPathSegments(segments.slice(0, depth));
        const ownerAtDepth = depth >= 2 ? ownerUserId : null;
        ensureNode(currentPath, ownerAtDepth);
        if (depth > 1) {
          const parentPath = joinPathSegments(segments.slice(0, depth - 1));
          ensureNode(parentPath, depth - 1 >= 2 ? ownerUserId : null).children.add(currentPath);
        }
      }
      ensureNode(folderPath, ownerUserId).entries.push(entry);
    });

    ensureNode(notebookRootPath, null);

    const countMemo = new Map<string, number>();
    const countSubtreeEntries = (path: string): number => {
      const cached = countMemo.get(path);
      if (cached != null) return cached;
      const node = nodes.get(path);
      if (!node) return 0;
      let total = node.entries.length;
      node.children.forEach((childPath) => {
        total += countSubtreeEntries(childPath);
      });
      node.subtreeEntryCount = total;
      countMemo.set(path, total);
      return total;
    };
    countSubtreeEntries(notebookRootPath);
    return { nodes };
  }, [
    folders,
    users,
    ownerRootByUserId,
    sortedEntries,
    userById,
    currentUser,
    notebookRootPath,
    notebookTemplatesRootPath,
    notebookTemplatesSharedRootPath
  ]);

  const availableTagOptions = useMemo(
    () => collectAvailableEntryTags(entryTagSeeds, visibleEntries),
    [entryTagSeeds, visibleEntries]
  );

  const visibleFolderOptions = useMemo(() => {
    return Array.from(tree.nodes.entries())
      .filter(([path, node]) =>
        shouldRenderFolderNode({
          path,
          node,
          notebookRootPath,
          notebookTemplatesRootPath,
          notebookTemplatesSharedRootPath,
          currentUserId: currentUser?.id ?? null,
          ownershipScope: effectiveOwnershipScope
        })
      )
      .filter(([path]) => path !== notebookRootPath)
      .sort((left, right) => {
        const depthDiff = splitPathSegments(left[0]).length - splitPathSegments(right[0]).length;
        if (depthDiff !== 0) return depthDiff;
        return left[0].localeCompare(right[0]);
      })
      .map(([path, node]) => ({ path, name: node.name }));
  }, [
    currentUser,
    effectiveOwnershipScope,
    notebookRootPath,
    notebookTemplatesRootPath,
    notebookTemplatesSharedRootPath,
    tree.nodes
  ]);

  const createableFolderTargets = useMemo(() => {
    const allowedRoots = [currentUserRoot, currentUserTemplateRoot].filter((path): path is string => Boolean(path));
    if (allowedRoots.length === 0) return [] as Array<{ path: string; name: string }>;

    return Array.from(tree.nodes.entries())
      .filter(([path]) => allowedRoots.some((rootPath) => isSameOrChildPath(path, rootPath)))
      .sort((left, right) => {
        const depthDiff = splitPathSegments(left[0]).length - splitPathSegments(right[0]).length;
        if (depthDiff !== 0) return depthDiff;
        return left[0].localeCompare(right[0]);
      })
      .map(([path, node]) => ({ path, name: node.name }));
  }, [currentUserRoot, currentUserTemplateRoot, tree.nodes]);

  const filteredCreateableFolderTargets = useMemo(() => {
    const normalizedQuery = folderCreatorQuery.trim().toLowerCase();
    if (!normalizedQuery) return createableFolderTargets;
    return createableFolderTargets.filter((target) => {
      return target.path.toLowerCase().includes(normalizedQuery) || target.name.toLowerCase().includes(normalizedQuery);
    });
  }, [createableFolderTargets, folderCreatorQuery]);

  const appliedFilterCount = useMemo(
    () =>
      countAppliedSidebarFilters({
        project: filters.project,
        tag: filters.tag,
        from: filters.from,
        to: filters.to
      }),
    [filters.from, filters.project, filters.tag, filters.to]
  );

  const pinnedEntries = useMemo(
    () => pinnedIds.map((id) => entriesById.get(id)).filter((entry): entry is Entry => Boolean(entry)),
    [pinnedIds, entriesById]
  );

  const recentEntries = useMemo(
    () =>
      recentIds
        .map((id) => entriesById.get(id))
        .filter((entry): entry is Entry => Boolean(entry))
        .filter((entry) => !pinnedIds.includes(entry.id)),
    [recentIds, pinnedIds, entriesById]
  );

  const canManageFolder = (path: string, ownerUserId: number | null) => {
    if (path === notebookRootPath) return false;
    if (!currentUser) return false;
    if (currentUser.role === "admin") return true;
    return ownerUserId != null && ownerUserId === currentUser.id;
  };

  const canMoveEntry = (entry: Entry) => entry.canEdit !== false && !entry.isLocked;

  const canDeleteEntry = (entry: Entry) => {
    if (!currentUser) return false;
    return entry.createdByUserId === currentUser.id && entry.canEdit !== false && !entry.isLocked;
  };

  const toggleFolder = (path: string) => {
    setOpenFolders((prev) => ({ ...prev, [path]: !prev[path] }));
  };

  const togglePin = (entryId: number) => {
    setPinnedIds((prev) => (prev.includes(entryId) ? prev.filter((id) => id !== entryId) : [entryId, ...prev]));
  };

  const openEntry = (entry: Entry) => {
    setRecentIds((prev) => [entry.id, ...prev.filter((id) => id !== entry.id)].slice(0, RECENT_LIMIT));
    onSelect(entry);
  };

  const handleEntryActivate = (entry: Entry, event: React.MouseEvent<HTMLButtonElement>) => {
    const modifierPressed = event.metaKey || event.ctrlKey;
    const rangePressed = event.shiftKey;
    if (modifierPressed || rangePressed) {
      return;
    }
    window.getSelection?.()?.removeAllRanges();
    setSelectionAnchorId(entry.id);
    setSelectedEntryIds([entry.id]);
    openEntry(entry);
  };

  const handleEntryMouseDown = (entry: Entry, event: React.MouseEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    const modifierPressed = event.metaKey || event.ctrlKey;
    const rangePressed = event.shiftKey;
    if (!modifierPressed && !rangePressed) return;
    event.preventDefault();
    window.getSelection?.()?.removeAllRanges();

    if (rangePressed && selectionAnchorId != null) {
      const anchorIndex = entryIndexById.get(selectionAnchorId);
      const targetIndex = entryIndexById.get(entry.id);
      if (anchorIndex != null && targetIndex != null) {
        const start = Math.min(anchorIndex, targetIndex);
        const end = Math.max(anchorIndex, targetIndex);
        const rangeIds = selectableEntryIds.slice(start, end + 1);
        setSelectedEntryIds((previous) => {
          if (modifierPressed) {
            return Array.from(new Set([...previous, ...rangeIds]));
          }
          return rangeIds;
        });
        return;
      }
    }

    if (modifierPressed) {
      setSelectionAnchorId(entry.id);
      setSelectedEntryIds((previous) =>
        previous.includes(entry.id) ? previous.filter((id) => id !== entry.id) : [...previous, entry.id]
      );
      return;
    }
  };

  const refreshFolderOpenState = (path: string) => {
    setOpenFolders((prev) => ({ ...prev, [path]: true }));
  };

  const openFolderCreator = (parentPath?: string) => {
    const fallbackPath = parentPath ?? currentUserRoot ?? currentUserTemplateRoot ?? createableFolderTargets[0]?.path ?? "";
    setContextMenu(null);
    setEntryContextMenu(null);
    setFilterMenuOpen(false);
    setSortMenuOpen(false);
    setFolderCreatorParentPath(fallbackPath);
    setFolderCreatorName("");
    setFolderCreatorQuery("");
    setFolderCreatorOpen(true);
  };

  const renameFolder = async (path: string) => {
    const currentName = splitPathSegments(path).pop() ?? "Folder";
    const nextName = window.prompt("New folder name", currentName)?.trim() ?? "";
    if (!nextName || nextName === currentName) return;
    const updatedPath = await onUpdateFolder(path, { newName: nextName });
    if (updatedPath) {
      refreshFolderOpenState(updatedPath);
      const parent = parentPathOf(updatedPath);
      if (parent) refreshFolderOpenState(parent);
    }
  };

  const deleteFolder = async (path: string) => {
    const confirmed = window.confirm(`Delete folder \"${path}\"?`);
    if (!confirmed) return;
    await onDeleteFolder(path);
  };

  const handleSearchChange = (value: string) => {
    onFilterChange({ ...filters, q: value });
  };

  const updateFilters = (next: Partial<SidebarProps["filters"]>) => {
    onFilterChange({ ...filters, ...next });
  };

  const handleCreateFolder = async () => {
    const trimmedName = sanitizePathSegment(folderCreatorName);
    const parentPath = joinPathSegments(splitPathSegments(folderCreatorParentPath));
    if (!trimmedName || !parentPath) return;
    setFolderCreateBusy(true);
    try {
      const createdPath = await onCreateFolder(trimmedName, parentPath);
      const fallbackPath = joinPathSegments([...splitPathSegments(parentPath), trimmedName]);
      const openPath = createdPath ? joinPathSegments(splitPathSegments(createdPath)) : fallbackPath;
      if (openPath) {
        refreshFolderOpenState(openPath);
      }
      refreshFolderOpenState(parentPath);
      if (createdPath) {
        setFolderCreatorOpen(false);
        setFolderCreatorName("");
        setFolderCreatorQuery("");
      }
    } finally {
      setFolderCreateBusy(false);
    }
  };

  const onFolderContextMenu = (event: React.MouseEvent, path: string) => {
    event.preventDefault();
    event.stopPropagation();
    const node = tree.nodes.get(path);
    if (!node) return;
    setEntryContextMenu(null);
    setContextMenu({
      x: event.clientX,
      y: event.clientY,
      path,
      name: node.name
    });
  };

  const onEntryContextMenu = (entry: Entry, event: React.MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const useCurrentSelection = selectedEntryIdSet.has(entry.id) && selectedEntryIds.length > 1;
    const entryIds = useCurrentSelection ? selectedEntryIds : [entry.id];
    if (!useCurrentSelection) {
      setSelectedEntryIds([entry.id]);
      setSelectionAnchorId(entry.id);
    }
    setContextMenu(null);
    setEntryContextMenu({
      x: event.clientX,
      y: event.clientY,
      entryIds,
      label: entry.title?.trim() || `Untitled #${entry.id}`
    });
  };

  const onFolderDragStart = (event: React.DragEvent, path: string) => {
    event.stopPropagation();
    setDragBadge(null);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData(DND_NOTEBOOK_MIME, "folder");
    event.dataTransfer.setData(DND_FOLDER_MIME, path);
    event.dataTransfer.setData("text/plain", path);
  };

  const onEntryDragStart = (event: React.DragEvent, entryId: number) => {
    event.stopPropagation();
    const entryIds =
      selectedEntryIdSet.has(entryId) && selectedEntryIds.length > 0 ? selectedEntryIds : [entryId];
    if (!selectedEntryIdSet.has(entryId) || selectedEntryIds.length === 0) {
      setSelectedEntryIds([entryId]);
      setSelectionAnchorId(entryId);
    }
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData(DND_NOTEBOOK_MIME, "entry");
    event.dataTransfer.setData(DND_ENTRY_MIME, String(entryIds[0]));
    event.dataTransfer.setData(DND_ENTRIES_MIME, JSON.stringify(entryIds));
    event.dataTransfer.setData("text/plain", entryIds.map((value) => String(value)).join(","));
    setDragBadge({
      count: entryIds.length,
      x: event.clientX,
      y: event.clientY
    });
  };

  const onEntryDragEnd = () => {
    setDragBadge(null);
  };

  const hasNotebookDragData = (dataTransfer: DataTransfer) =>
    dataTransferHasType(dataTransfer, DND_NOTEBOOK_MIME) ||
    dataTransferHasType(dataTransfer, DND_FOLDER_MIME) ||
    dataTransferHasType(dataTransfer, DND_ENTRIES_MIME) ||
    dataTransferHasType(dataTransfer, DND_ENTRY_MIME) ||
    dataTransferHasType(dataTransfer, "text/plain");

  const parseDraggedFolderPath = (dataTransfer: DataTransfer) => {
    const custom = dataTransfer.getData(DND_FOLDER_MIME).trim();
    const raw = custom || dataTransfer.getData("text/plain").trim();
    if (!raw || /^\d+$/.test(raw)) return "";
    const normalized = joinPathSegments(splitPathSegments(raw));
    if (!normalized) return "";
    if (!isSameOrChildPath(normalized, notebookRootPath)) return "";
    return normalized;
  };

  const parseDraggedEntryIds = (dataTransfer: DataTransfer) => {
    const ids: number[] = [];
    const pushIds = (values: number[]) => {
      values.forEach((value) => {
        if (Number.isFinite(value) && value > 0) {
          ids.push(value);
        }
      });
    };

    const customMulti = dataTransfer.getData(DND_ENTRIES_MIME).trim();
    if (customMulti) {
      try {
        const parsed = JSON.parse(customMulti);
        if (Array.isArray(parsed)) {
          pushIds(parsed.map((value) => Number(value)));
        }
      } catch {
        // no-op
      }
    }

    const custom = dataTransfer.getData(DND_ENTRY_MIME).trim();
    if (custom) {
      pushIds(
        custom
          .split(/[,\s]+/)
          .map((value) => Number(value))
      );
    }

    const raw = dataTransfer.getData("text/plain").trim();
    if (raw) {
      pushIds(
        raw
          .split(/[,\s]+/)
          .map((value) => Number(value))
      );
    }

    return Array.from(new Set(ids));
  };

  const onFolderDragOver = (targetPath: string, event: React.DragEvent) => {
    if (!hasNotebookDragData(event.dataTransfer)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setDropTargetPath(targetPath);
    setDragBadge((previous) => (previous ? { ...previous, x: event.clientX, y: event.clientY } : previous));
  };

  const onFolderDragLeave = (targetPath: string) => {
    setDropTargetPath((current) => (current === targetPath ? null : current));
  };

  const onFolderDrop = async (targetPath: string, event: React.DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setDropTargetPath(null);
    setDragBadge(null);
    if (!hasNotebookDragData(event.dataTransfer)) return;

    const draggedFolderPath = parseDraggedFolderPath(event.dataTransfer);
    if (draggedFolderPath) {
      if (
        draggedFolderPath !== targetPath &&
        !isSameOrChildPath(targetPath, draggedFolderPath)
      ) {
        await onUpdateFolder(draggedFolderPath, { newParentPath: targetPath });
        refreshFolderOpenState(targetPath);
      }
      return;
    }

    const draggedEntryIds = parseDraggedEntryIds(event.dataTransfer);
    const uniqueEntryIds = Array.from(new Set(draggedEntryIds));
    if (uniqueEntryIds.length > 0) {
      await onMoveEntries(uniqueEntryIds, targetPath);
      refreshFolderOpenState(targetPath);
    }
  };

  useEffect(() => {
    localStorage.setItem("labbook.pinnedEntries", JSON.stringify(pinnedIds));
  }, [pinnedIds]);

  useEffect(() => {
    localStorage.setItem("labbook.entrySort", sortValue);
  }, [sortValue]);

  useEffect(() => {
    localStorage.setItem("labbook.recentEntries", JSON.stringify(recentIds));
  }, [recentIds]);

  useEffect(() => {
    localStorage.setItem("labbook.recentSectionOpen", recentSectionOpen ? "true" : "false");
  }, [recentSectionOpen]);

  useEffect(() => {
    localStorage.setItem("labbook.openFolders", JSON.stringify(openFolders));
  }, [openFolders]);

  useEffect(() => {
    const normalizedPath = joinPathSegments(splitPathSegments(focusedFolderPath ?? ""));
    if (!normalizedPath) return;
    const pathChain = splitPathSegments(normalizedPath).map((_, index, segments) =>
      joinPathSegments(segments.slice(0, index + 1))
    );
    if (pathChain.length === 0) return;
    setOpenFolders((prev) => {
      let changed = false;
      const next = { ...prev };
      pathChain.forEach((path) => {
        if (next[path]) return;
        next[path] = true;
        changed = true;
      });
      return changed ? next : prev;
    });
  }, [focusedFolderPath]);

  useEffect(() => {
    const normalizedPath = joinPathSegments(splitPathSegments(filters.project));
    if (!normalizedPath) return;
    const pathChain = splitPathSegments(normalizedPath).map((_, index, segments) =>
      joinPathSegments(segments.slice(0, index + 1))
    );
    if (pathChain.length === 0) return;
    setOpenFolders((prev) => {
      let changed = false;
      const next = { ...prev };
      pathChain.forEach((path) => {
        if (next[path]) return;
        next[path] = true;
        changed = true;
      });
      return changed ? next : prev;
    });
  }, [filters.project]);

  const visibleTreeRootPath = useMemo(() => {
    const normalizedPath = joinPathSegments(splitPathSegments(focusedFolderPath ?? ""));
    if (!normalizedPath || normalizedPath === notebookRootPath) return notebookRootPath;
    const node = tree.nodes.get(normalizedPath);
    if (!node) return notebookRootPath;
    if (
      !shouldRenderFolderNode({
        path: normalizedPath,
        node,
        notebookRootPath,
        notebookTemplatesRootPath,
        notebookTemplatesSharedRootPath,
        currentUserId: currentUser?.id ?? null,
        ownershipScope: effectiveOwnershipScope
      })
    ) {
      return notebookRootPath;
    }
    return normalizedPath;
  }, [
    currentUser,
    effectiveOwnershipScope,
    focusedFolderPath,
    notebookRootPath,
    notebookTemplatesRootPath,
    notebookTemplatesSharedRootPath,
    tree.nodes
  ]);

  useEffect(() => {
    const normalizedPath = joinPathSegments(splitPathSegments(focusedFolderPath ?? ""));
    if (!normalizedPath || normalizedPath === visibleTreeRootPath) return;
    onFocusedFolderPathChange(null);
  }, [focusedFolderPath, onFocusedFolderPathChange, visibleTreeRootPath]);

  const focusFolderTree = (path: string) => {
    const normalizedPath = joinPathSegments(splitPathSegments(path));
    if (!normalizedPath || normalizedPath === notebookRootPath) {
      onFocusedFolderPathChange(null);
      return;
    }
    onFocusedFolderPathChange(focusedFolderPath === normalizedPath ? null : normalizedPath);
  };

  useEffect(() => {
    if (!currentUser) {
      setEntryTagSeeds([]);
      return;
    }
    let cancelled = false;
    fetchEntryTags()
      .then((tags) => {
        if (!cancelled) {
          setEntryTagSeeds(tags);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setEntryTagSeeds([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [currentUser]);

  useEffect(() => {
    if (!contextMenu && !entryContextMenu && !filterMenuOpen && !sortMenuOpen) return;
    const close = () => {
      setContextMenu(null);
      setEntryContextMenu(null);
      setFilterMenuOpen(false);
      setSortMenuOpen(false);
    };
    const keyHandler = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("click", close);
    window.addEventListener("contextmenu", close);
    window.addEventListener("keydown", keyHandler);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("contextmenu", close);
      window.removeEventListener("keydown", keyHandler);
    };
  }, [contextMenu, entryContextMenu, filterMenuOpen, sortMenuOpen]);

  useEffect(() => {
    const clearDragBadge = () => setDragBadge(null);
    window.addEventListener("dragend", clearDragBadge);
    window.addEventListener("drop", clearDragBadge);
    return () => {
      window.removeEventListener("dragend", clearDragBadge);
      window.removeEventListener("drop", clearDragBadge);
    };
  }, []);

  useEffect(() => {
    setSelectedEntryIds((previous) => previous.filter((entryId) => entriesById.has(entryId)));
  }, [entriesById]);

  useEffect(() => {
    if (selectionAnchorId == null || entriesById.has(selectionAnchorId)) return;
    setSelectionAnchorId(null);
  }, [entriesById, selectionAnchorId]);

  useEffect(() => {
    if (!folderCreatorOpen) return;
    const keyHandler = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setFolderCreatorOpen(false);
      }
    };
    window.addEventListener("keydown", keyHandler);
    return () => window.removeEventListener("keydown", keyHandler);
  }, [folderCreatorOpen]);

  useEffect(() => {
    if (!folderCreatorOpen) return;
    if (folderCreatorParentPath && createableFolderTargets.some((target) => target.path === folderCreatorParentPath)) {
      return;
    }
    setFolderCreatorParentPath(currentUserRoot ?? currentUserTemplateRoot ?? createableFolderTargets[0]?.path ?? "");
  }, [createableFolderTargets, currentUserRoot, currentUserTemplateRoot, folderCreatorOpen, folderCreatorParentPath]);

  useEffect(() => {
    if (activeId == null) return;
    setSelectedEntryIds((previous) => (previous.length <= 1 ? [activeId] : previous));
    setSelectionAnchorId((previous) => (previous == null ? activeId : previous));
  }, [activeId]);

  const handleSidebarKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    const target = event.target as HTMLElement | null;
    const inTextInput =
      target?.tagName === "INPUT" ||
      target?.tagName === "TEXTAREA" ||
      target?.isContentEditable === true;
    if (inTextInput) return;

    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "a") {
      event.preventDefault();
      setSelectedEntryIds(selectableEntryIds);
      setSelectionAnchorId(selectableEntryIds[0] ?? null);
      return;
    }

    if (event.key === "Escape") {
      if (activeId != null) {
        setSelectedEntryIds([activeId]);
        setSelectionAnchorId(activeId);
      } else {
        setSelectedEntryIds([]);
        setSelectionAnchorId(null);
      }
    }
  };

  const toSidebarRelativePoint = (clientX: number, clientY: number) => {
    const container = sidebarListRef.current;
    if (!container) return null;
    const rect = container.getBoundingClientRect();
    const x = clientX - rect.left + container.scrollLeft;
    const y = clientY - rect.top + container.scrollTop;
    return { x, y };
  };

  const normalizeMarqueeRect = (selection: SidebarMarqueeSelection) => ({
    left: Math.min(selection.startX, selection.endX),
    top: Math.min(selection.startY, selection.endY),
    width: Math.abs(selection.endX - selection.startX),
    height: Math.abs(selection.endY - selection.startY)
  });

  const getIntersectingEntryIds = (selection: SidebarMarqueeSelection) => {
    const container = sidebarListRef.current;
    if (!container) return [] as number[];
    const rect = container.getBoundingClientRect();
    const marqueeRect = normalizeMarqueeRect(selection);
    const entryNodes = container.querySelectorAll<HTMLButtonElement>(".entry-row[data-entry-id]");
    const matches: number[] = [];

    entryNodes.forEach((node) => {
      const rawId = node.dataset.entryId;
      const entryId = Number(rawId);
      if (!Number.isFinite(entryId)) return;
      const nodeRect = node.getBoundingClientRect();
      const nodeLeft = nodeRect.left - rect.left + container.scrollLeft;
      const nodeTop = nodeRect.top - rect.top + container.scrollTop;
      const intersects =
        nodeLeft < marqueeRect.left + marqueeRect.width &&
        nodeLeft + nodeRect.width > marqueeRect.left &&
        nodeTop < marqueeRect.top + marqueeRect.height &&
        nodeTop + nodeRect.height > marqueeRect.top;
      if (intersects) {
        matches.push(entryId);
      }
    });

    return matches;
  };

  const applyMarqueeSelection = (selection: SidebarMarqueeSelection) => {
    const hoveredIds = getIntersectingEntryIds(selection);
    const nextSelection = selection.additive
      ? Array.from(new Set([...selection.baselineSelection, ...hoveredIds]))
      : hoveredIds;
    setSelectedEntryIds(nextSelection);
    if (hoveredIds.length > 0) {
      setSelectionAnchorId(hoveredIds[hoveredIds.length - 1]);
    }
  };

  const stopMarqueeSelection = () => {
    marqueeSelectionRef.current = null;
    setMarqueeSelection(null);
  };

  const handleSidebarListMouseDown = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement | null;
    if (!target) return;
    if (target.closest(".entry-row")) return;
    if (target.closest(".entry-pin")) return;
    if (target.closest(".folder-toggle")) return;
    if (target.closest(".sidebar-section-toggle")) return;
    if (target.closest("input,select,textarea")) return;

    const point = toSidebarRelativePoint(event.clientX, event.clientY);
    if (!point) return;
    event.preventDefault();
    window.getSelection?.()?.removeAllRanges();

    const additive = event.metaKey || event.ctrlKey;
    const nextSelection: SidebarMarqueeSelection = {
      startX: point.x,
      startY: point.y,
      endX: point.x,
      endY: point.y,
      additive,
      baselineSelection: additive ? selectedEntryIds : []
    };
    marqueeSelectionRef.current = nextSelection;
    setMarqueeSelection(nextSelection);
    if (!additive) {
      setSelectedEntryIds([]);
    }

    const onMouseMove = (moveEvent: MouseEvent) => {
      const active = marqueeSelectionRef.current;
      if (!active) return;
      const movePoint = toSidebarRelativePoint(moveEvent.clientX, moveEvent.clientY);
      if (!movePoint) return;
      const updated: SidebarMarqueeSelection = {
        ...active,
        endX: movePoint.x,
        endY: movePoint.y
      };
      marqueeSelectionRef.current = updated;
      setMarqueeSelection(updated);
      applyMarqueeSelection(updated);
    };

    const onMouseUp = () => {
      window.removeEventListener("mousemove", onMouseMove);
      stopMarqueeSelection();
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp, { once: true });
  };

  const marqueeRect = marqueeSelection ? normalizeMarqueeRect(marqueeSelection) : null;
  const entryContextEntries = useMemo(() => {
    if (!entryContextMenu) return [] as Entry[];
    return entryContextMenu.entryIds
      .map((entryId) => entriesById.get(entryId))
      .filter((entry): entry is Entry => Boolean(entry));
  }, [entryContextMenu, entriesById]);
  const entryContextCanOpen = entryContextEntries.length === 1;
  const entryContextCanShare = entryContextEntries.length === 1;
  const entryContextCanMove = entryContextEntries.length > 0 && entryContextEntries.every((entry) => canMoveEntry(entry));
  const entryContextCanDelete = entryContextEntries.length > 0 && entryContextEntries.every((entry) => canDeleteEntry(entry));
  const folderContextNode = contextMenu ? tree.nodes.get(contextMenu.path) ?? null : null;
  const folderContextCanManage = Boolean(
    contextMenu && folderContextNode && canManageFolder(contextMenu.path, folderContextNode.ownerUserId)
  );
  const selectedMovableEntryIds = selectedEntryIds.filter((entryId) => {
    const entry = entriesById.get(entryId);
    return entry ? canMoveEntry(entry) : false;
  });
  const folderContextCanMoveSelected = Boolean(contextMenu && selectedMovableEntryIds.length > 0);
  const sidebarBounds = sidebarRef.current?.getBoundingClientRect() ?? null;
  const entryContextMenuPosition = entryContextMenu
    ? getClampedMenuPosition(
        entryContextMenu.x,
        entryContextMenu.y,
        SIDEBAR_ENTRY_CONTEXT_MENU_WIDTH,
        SIDEBAR_ENTRY_CONTEXT_MENU_ESTIMATED_HEIGHT,
        sidebarBounds
      )
    : null;
  const folderContextMenuPosition = contextMenu
    ? getClampedMenuPosition(
        contextMenu.x,
        contextMenu.y,
        SIDEBAR_FOLDER_CONTEXT_MENU_WIDTH,
        SIDEBAR_FOLDER_CONTEXT_MENU_ESTIMATED_HEIGHT,
        sidebarBounds
      )
    : null;
  const filterMenuPosition = filterMenuOpen
    ? getAnchorMenuPosition(
        filterButtonRef.current,
        SIDEBAR_FILTER_MENU_WIDTH,
        SIDEBAR_FILTER_MENU_ESTIMATED_HEIGHT,
        sidebarBounds
      )
    : null;
  const sortMenuPosition = sortMenuOpen
    ? getAnchorMenuPosition(
        sortButtonRef.current,
        SIDEBAR_SORT_MENU_WIDTH,
        SIDEBAR_SORT_MENU_ESTIMATED_HEIGHT,
        sidebarBounds
      )
    : null;
  const selectedFolderLabel = filters.project ? splitPathSegments(filters.project).pop() ?? filters.project : "Any folder";
  const selectedSortLabel = getSortOptionLabel(sortValue);
  const searchPlaceholder = sidebarToolbarCompact ? "Search entries" : "Search notebook entries";

  return (
    <aside
      className={`sidebar workspace-sidebar-shell ${compact ? "sidebar-compact" : ""} ${sidebarToolbarCompact ? "sidebar-toolbar-compact" : ""}`}
      onKeyDown={handleSidebarKeyDown}
      ref={sidebarRef}
    >
      <div className="sidebar-header minimal">
        <div className="sidebar-heading">
          <h2>Notebook</h2>
          {!compact ? <p className="muted">Filesystem, pinned, and recent entries</p> : null}
        </div>
      </div>

      <div className="sidebar-toolbar">
        <label className="sidebar-search-input">
          <Search size={14} />
          <input
            type="search"
            placeholder={searchPlaceholder}
            value={filters.q}
            onChange={(event) => handleSearchChange(event.target.value)}
          />
        </label>
        <div className="sidebar-toolbar-actions">
          <button
            className="sidebar-toolbar-button"
            type="button"
            onClick={() => openFolderCreator()}
            aria-label="Add folder"
            title="Create a folder in your workspace"
          >
            <FolderPlus size={14} />
            {!sidebarToolbarCompact ? <span className="sidebar-toolbar-label">Add folder</span> : null}
          </button>
          <button
            ref={filterButtonRef}
            className={`sidebar-toolbar-button${filterMenuOpen ? " active" : ""}${appliedFilterCount > 0 ? " has-badge" : ""}`}
            type="button"
            aria-label="Filter entries"
            title="Filter notebook entries"
            onClick={(event) => {
              event.stopPropagation();
              setContextMenu(null);
              setEntryContextMenu(null);
              setSortMenuOpen(false);
              setFilterMenuOpen((previous) => !previous);
            }}
          >
            <SlidersHorizontal size={14} />
            {!sidebarToolbarCompact ? <span className="sidebar-toolbar-label">Filter</span> : null}
            {appliedFilterCount > 0 ? <span className="sidebar-toolbar-badge">{appliedFilterCount}</span> : null}
          </button>
          <button
            ref={sortButtonRef}
            className={`sidebar-toolbar-button${sortMenuOpen ? " active" : ""}`}
            type="button"
            aria-label="Sort entries"
            title="Sort notebook entries"
            onClick={(event) => {
              event.stopPropagation();
              setContextMenu(null);
              setEntryContextMenu(null);
              setFilterMenuOpen(false);
              setSortMenuOpen((previous) => !previous);
            }}
          >
            <ArrowUpDown size={14} />
            {!sidebarToolbarCompact ? <span className="sidebar-toolbar-label">Sort</span> : null}
          </button>
        </div>
      </div>

      {filterMenuOpen ? (
        <div
          className={`context-menu sidebar-control-menu sidebar-filter-menu ${SIDEBAR_MENU_SURFACE_CLASS}`}
          style={
            filterMenuPosition
              ? { left: filterMenuPosition.left, top: filterMenuPosition.top }
              : { left: sidebarBounds?.left ?? 0, top: sidebarBounds?.top ?? 0 }
          }
          onClick={(event) => event.stopPropagation()}
        >
          <div className={`context-menu-header ${SIDEBAR_MENU_HEADER_CLASS}`}>
            <span>Filters</span>
            <strong>{appliedFilterCount > 0 ? `${appliedFilterCount} active` : "All entries"}</strong>
          </div>
          <div className="sidebar-control-section gap-2">
            <div className="sidebar-control-section-header">
              <span>Folder</span>
              {filters.project ? (
                <button type="button" className={SIDEBAR_MENU_CLEAR_BUTTON_CLASS} onClick={() => updateFilters({ project: "" })}>
                  Clear
                </button>
              ) : null}
            </div>
            <div className="sidebar-filter-current text-[10px]">{selectedFolderLabel}</div>
            <div className="sidebar-option-list gap-2">
              <button
                type="button"
                className={`${SIDEBAR_MENU_ITEM_CLASS}${!filters.project ? ` ${SIDEBAR_MENU_ITEM_ACTIVE_CLASS}` : ""}`}
                onClick={() => updateFilters({ project: "" })}
              >
                <span className="sidebar-option-copy !grid-cols-[18px_minmax(0,1fr)] !items-center !gap-2">
                  <span className="sidebar-menu-icon-chip flex h-[18px] w-[18px] items-center justify-center rounded-md">
                    <Folder size={12} />
                  </span>
                  <span className="sidebar-option-title">Any folder</span>
                </span>
                {!filters.project ? <Check size={14} /> : null}
              </button>
              {visibleFolderOptions.map((folder) => (
                <button
                  key={`filter-folder-${folder.path}`}
                  type="button"
                  className={`${SIDEBAR_MENU_ITEM_CLASS}${filters.project === folder.path ? ` ${SIDEBAR_MENU_ITEM_ACTIVE_CLASS}` : ""}`}
                  onClick={() => updateFilters({ project: folder.path })}
                >
                  <span className="sidebar-option-copy !grid-cols-[18px_minmax(0,1fr)] !items-center !gap-x-2 !gap-y-0.5">
                    <span className="sidebar-menu-icon-chip flex h-[18px] w-[18px] items-center justify-center rounded-md">
                      <Folder size={12} />
                    </span>
                    <span className="sidebar-option-title">{folder.name}</span>
                    <span />
                    <span className="sidebar-option-meta">{folder.path}</span>
                  </span>
                  {filters.project === folder.path ? <Check size={14} /> : null}
                </button>
              ))}
            </div>
          </div>
          <div className="sidebar-control-section gap-2">
            <div className="sidebar-control-section-header">
              <span>Tag</span>
              {filters.tag ? (
                <button type="button" className={SIDEBAR_MENU_CLEAR_BUTTON_CLASS} onClick={() => updateFilters({ tag: "" })}>
                  Clear
                </button>
              ) : null}
            </div>
            <div className="sidebar-option-list gap-2">
              <button
                type="button"
                className={`${SIDEBAR_MENU_ITEM_CLASS}${!filters.tag ? ` ${SIDEBAR_MENU_ITEM_ACTIVE_CLASS}` : ""}`}
                onClick={() => updateFilters({ tag: "" })}
              >
                <span className="sidebar-option-copy !grid-cols-[18px_minmax(0,1fr)] !items-center !gap-2">
                  <span className="sidebar-menu-icon-chip flex h-[18px] w-[18px] items-center justify-center rounded-md">
                    <Hash size={12} />
                  </span>
                  <span className="sidebar-option-title">Any tag</span>
                </span>
                {!filters.tag ? <Check size={14} /> : null}
              </button>
              {availableTagOptions.length === 0 ? (
                <div className="sidebar-control-empty">No tags are in use yet.</div>
              ) : (
                availableTagOptions.map((tag) => (
                  <button
                    key={`filter-tag-${tag}`}
                    type="button"
                    className={`${SIDEBAR_MENU_ITEM_CLASS}${filters.tag === tag ? ` ${SIDEBAR_MENU_ITEM_ACTIVE_CLASS}` : ""}`}
                    onClick={() => updateFilters({ tag })}
                  >
                    <span className="sidebar-option-copy !grid-cols-[18px_minmax(0,1fr)] !items-center !gap-2">
                      <span className="sidebar-menu-icon-chip flex h-[18px] w-[18px] items-center justify-center rounded-md">
                        <Hash size={12} />
                      </span>
                      <span className="sidebar-option-title">{tag}</span>
                    </span>
                    {filters.tag === tag ? <Check size={14} /> : null}
                  </button>
                ))
              )}
            </div>
          </div>
          <div className="sidebar-control-section gap-2">
            <div className="sidebar-control-section-header">
              <span>Updated date</span>
              {filters.from || filters.to ? (
                <button type="button" className={SIDEBAR_MENU_CLEAR_BUTTON_CLASS} onClick={() => updateFilters({ from: "", to: "" })}>
                  Clear
                </button>
              ) : null}
            </div>
            <div className="sidebar-date-fields">
              <label>
                <span>From</span>
                <input type="date" value={filters.from} onChange={(event) => updateFilters({ from: event.target.value })} />
              </label>
              <label>
                <span>To</span>
                <input type="date" value={filters.to} onChange={(event) => updateFilters({ to: event.target.value })} />
              </label>
            </div>
          </div>
          <div className="sidebar-control-footer">
            <button
              type="button"
              className={`${SIDEBAR_MENU_CLEAR_BUTTON_CLASS} !px-3`}
              disabled={appliedFilterCount === 0}
              onClick={() => updateFilters({ project: "", tag: "", from: "", to: "" })}
            >
              Clear all filters
            </button>
          </div>
        </div>
      ) : null}

      {sortMenuOpen ? (
        <div
          className={`context-menu sidebar-control-menu sidebar-sort-menu ${SIDEBAR_MENU_SURFACE_CLASS}`}
          style={
            sortMenuPosition
              ? { left: sortMenuPosition.left, top: sortMenuPosition.top }
              : { left: sidebarBounds?.left ?? 0, top: sidebarBounds?.top ?? 0 }
          }
          onClick={(event) => event.stopPropagation()}
        >
          <div className={`context-menu-header ${SIDEBAR_MENU_HEADER_CLASS}`}>
            <span>Sort</span>
            <strong>{selectedSortLabel}</strong>
          </div>
          {currentUser?.role === "admin" ? (
            <div className="sidebar-control-section gap-2">
              <div className="sidebar-control-section-header">
                <span>Scope</span>
              </div>
              <div className="sidebar-option-list !max-h-none !overflow-visible">
                {([
                  { value: "mine", label: "Only my entries" },
                  { value: "all", label: "All entries and folders" }
                ] as const).map((option) => (
                  <button
                    key={`scope-${option.value}`}
                    type="button"
                    className={`${SIDEBAR_MENU_ITEM_CLASS}${ownershipScope === option.value ? ` ${SIDEBAR_MENU_ITEM_ACTIVE_CLASS}` : ""}`}
                    onClick={() => setOwnershipScope(option.value)}
                  >
                    <span>{option.label}</span>
                    {ownershipScope === option.value ? <Check size={14} /> : null}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          <div className="sidebar-option-list !max-h-none !overflow-visible">
            {SORT_OPTIONS.map((option) => (
              <button
                key={`sort-${option.value}`}
                type="button"
                className={`${SIDEBAR_MENU_ITEM_CLASS}${sortValue === option.value ? ` ${SIDEBAR_MENU_ITEM_ACTIVE_CLASS}` : ""}`}
                onClick={() => {
                  setSortValue(option.value);
                  setSortMenuOpen(false);
                }}
              >
                <span className="sidebar-option-copy !grid-cols-[18px_minmax(0,1fr)] !items-center !gap-2">
                  <span className="sidebar-menu-icon-chip flex h-[18px] w-[18px] items-center justify-center rounded-md">
                    <ArrowUpDown size={12} />
                  </span>
                  <span className="sidebar-option-title">{option.label}</span>
                </span>
                {sortValue === option.value ? <Check size={14} /> : null}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="workspace-sidebar-content">
        <div
          ref={sidebarListRef}
          className={`sidebar-list tree${marqueeRect ? " marquee-active" : ""}`}
          onMouseDown={handleSidebarListMouseDown}
        >
        {pinnedEntries.length > 0 ? (
          <div className="sidebar-section">
            <div className="sidebar-section-header">
              <Pin size={12} />
              <span>Pinned</span>
            </div>
            <div className="sidebar-section-list">
              {pinnedEntries.map((entry) => (
                <SidebarEntryRow
                  key={`pin-${entry.id}`}
                  entry={entry}
                  compact={compact}
                  active={entry.id === activeId}
                  selected={selectedEntryIdSet.has(entry.id)}
                  pinned
                  draggable
                  onMouseDown={(event) => handleEntryMouseDown(entry, event)}
                  onContextMenu={(event) => onEntryContextMenu(entry, event)}
                  onDragStart={(event) => onEntryDragStart(event, entry.id)}
                  onDragEnd={onEntryDragEnd}
                  onActivate={handleEntryActivate}
                  onTogglePin={togglePin}
                />
              ))}
            </div>
          </div>
        ) : null}

        {recentEntries.length > 0 ? (
          <div className="sidebar-section">
            <button
              className="sidebar-section-header sidebar-section-toggle"
              type="button"
              onClick={() => setRecentSectionOpen((prev) => !prev)}
              aria-expanded={recentSectionOpen}
              aria-controls="sidebar-recent-list"
            >
              <Clock3 size={12} />
              <span>Recent</span>
              <span className="sidebar-section-caret" aria-hidden="true">
                {recentSectionOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              </span>
            </button>
            {recentSectionOpen ? (
              <div className="sidebar-section-list" id="sidebar-recent-list">
                {recentEntries.map((entry) => (
                  <SidebarEntryRow
                    key={`recent-${entry.id}`}
                    entry={entry}
                    compact={compact}
                    active={entry.id === activeId}
                    selected={selectedEntryIdSet.has(entry.id)}
                    pinned={pinnedIds.includes(entry.id)}
                    draggable
                    onMouseDown={(event) => handleEntryMouseDown(entry, event)}
                    onContextMenu={(event) => onEntryContextMenu(entry, event)}
                    onDragStart={(event) => onEntryDragStart(event, entry.id)}
                    onDragEnd={onEntryDragEnd}
                    onActivate={handleEntryActivate}
                    onTogglePin={togglePin}
                  />
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="sidebar-section">
          <div className="sidebar-section-header">
            <FolderOpen size={12} />
            <span>Folders</span>
          </div>
          <FolderTreeNode
            path={visibleTreeRootPath}
            visibleTreeRootPath={visibleTreeRootPath}
            notebookRootPath={notebookRootPath}
            notebookTemplatesRootPath={notebookTemplatesRootPath}
            notebookTemplatesSharedRootPath={notebookTemplatesSharedRootPath}
            nodes={tree.nodes}
            openFolders={openFolders}
            dropTargetPath={dropTargetPath}
            canManageFolder={canManageFolder}
            currentUserId={currentUser?.id ?? null}
            ownershipScope={effectiveOwnershipScope}
            onToggleFolder={toggleFolder}
            onFolderDoubleClick={focusFolderTree}
            onFolderContextMenu={onFolderContextMenu}
            onFolderDragStart={onFolderDragStart}
            onFolderDrop={onFolderDrop}
            onFolderDragOver={onFolderDragOver}
            onFolderDragLeave={onFolderDragLeave}
            onEntryDragStart={onEntryDragStart}
            onEntryDragEnd={onEntryDragEnd}
            onEntryMouseDown={handleEntryMouseDown}
            onEntryContextMenu={onEntryContextMenu}
            selectedEntryIdSet={selectedEntryIdSet}
            onEntryActivate={handleEntryActivate}
            activeId={activeId}
            compact={compact}
            pinnedIds={pinnedIds}
            onTogglePin={togglePin}
          />
          {visibleEntries.length === 0 ? <div className="empty">No entries yet.</div> : null}
        </div>
        {marqueeRect ? (
          <div
            className="sidebar-marquee"
            style={{
              left: `${marqueeRect.left}px`,
              top: `${marqueeRect.top}px`,
              width: `${marqueeRect.width}px`,
              height: `${marqueeRect.height}px`
            }}
          />
        ) : null}
        </div>
      </div>
      {footer}
      {dragBadge ? (
        <div className="sidebar-drag-badge" style={{ left: dragBadge.x + 14, top: dragBadge.y + 14 }}>
          Moving {dragBadge.count} {dragBadge.count === 1 ? "entry" : "entries"}
        </div>
      ) : null}

      {contextMenu ? (
        <div
          className={`context-menu sidebar-folder-context-menu ${SIDEBAR_MENU_SURFACE_CLASS}`}
          style={
            folderContextMenuPosition
              ? { left: folderContextMenuPosition.left, top: folderContextMenuPosition.top }
              : { left: contextMenu.x, top: contextMenu.y }
          }
          onClick={(event) => event.stopPropagation()}
        >
          <div className={`context-menu-header ${SIDEBAR_MENU_HEADER_CLASS}`}>
            <span>Folder</span>
            <strong>{contextMenu.name}</strong>
          </div>
          <button
            type="button"
            className={SIDEBAR_CONTEXT_BUTTON_CLASS}
            disabled={!folderContextCanMoveSelected}
            onClick={() => {
              if (!folderContextCanMoveSelected) return;
              void onMoveEntries(selectedMovableEntryIds, contextMenu.path);
              setContextMenu(null);
            }}
          >
            Move selected here
          </button>
          <button
            type="button"
            className={SIDEBAR_CONTEXT_BUTTON_CLASS}
            disabled={!folderContextCanManage}
            onClick={() => {
              openFolderCreator(contextMenu.path);
              setContextMenu(null);
            }}
          >
            New subfolder
          </button>
          <button
            type="button"
            className={SIDEBAR_CONTEXT_BUTTON_CLASS}
            disabled={!folderContextCanManage}
            onClick={() => void renameFolder(contextMenu.path).then(() => setContextMenu(null))}
          >
            Rename folder
          </button>
          <button
            type="button"
            className={`${SIDEBAR_CONTEXT_BUTTON_CLASS} sidebar-context-button-danger`}
            disabled={!folderContextCanManage}
            onClick={() => void deleteFolder(contextMenu.path).then(() => setContextMenu(null))}
          >
            Delete folder
          </button>
        </div>
      ) : null}
      {entryContextMenu ? (
        <div
          className={`context-menu sidebar-entry-context-menu ${SIDEBAR_MENU_SURFACE_CLASS}`}
          style={
            entryContextMenuPosition
              ? { left: entryContextMenuPosition.left, top: entryContextMenuPosition.top }
              : { left: entryContextMenu.x, top: entryContextMenu.y }
          }
          onClick={(event) => event.stopPropagation()}
        >
          <div className={`context-menu-header ${SIDEBAR_MENU_HEADER_CLASS}`}>
            <span>{entryContextMenu.entryIds.length === 1 ? "Entry" : "Entries"}</span>
            <strong>
              {entryContextMenu.entryIds.length === 1
                ? entryContextMenu.label
                : `${entryContextMenu.entryIds.length} selected`}
            </strong>
          </div>
          <button
            type="button"
            className={SIDEBAR_CONTEXT_BUTTON_CLASS}
            disabled={!entryContextCanOpen}
            onClick={() => {
              if (!entryContextCanOpen) return;
              const entry = entryContextEntries[0];
              if (!entry) return;
              openEntry(entry);
              setEntryContextMenu(null);
            }}
          >
            Open
          </button>
          <button
            type="button"
            className={SIDEBAR_CONTEXT_BUTTON_CLASS}
            disabled={!entryContextCanMove}
            onClick={() => {
              if (!entryContextCanMove) return;
              const currentProjects = Array.from(
                new Set(entryContextEntries.map((entry) => entry.project?.trim() || "").filter(Boolean))
              );
              const defaultPath = currentProjects.length === 1 ? currentProjects[0] : "";
              const requestedPath =
                window.prompt(
                  entryContextEntries.length === 1 ? "Move entry to folder path" : "Move selected entries to folder path",
                  defaultPath
                )?.trim() ?? "";
              if (!requestedPath) return;
              void onMoveEntries(
                entryContextEntries.map((entry) => entry.id),
                requestedPath
              );
              setEntryContextMenu(null);
            }}
          >
            Move to folder...
          </button>
          <button
            type="button"
            className={SIDEBAR_CONTEXT_BUTTON_CLASS}
            disabled={!entryContextCanShare}
            onClick={() => {
              if (!entryContextCanShare) return;
              const entry = entryContextEntries[0];
              if (!entry) return;
              void onShareEntry(entry);
              setEntryContextMenu(null);
            }}
          >
            Share
          </button>
          <button
            type="button"
            className={`${SIDEBAR_CONTEXT_BUTTON_CLASS} sidebar-context-button-danger`}
            disabled={!entryContextCanDelete}
            onClick={() => {
              if (!entryContextCanDelete) return;
              void onDeleteEntries(entryContextEntries.map((entry) => entry.id));
              setEntryContextMenu(null);
            }}
          >
            Delete
          </button>
        </div>
      ) : null}
      {folderCreatorOpen ? (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setFolderCreatorOpen(false);
            }
          }}
        >
          <div className="modal sidebar-folder-modal" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>Create folder</h3>
                <p>Pick a folder in your workspace and name the new folder.</p>
              </div>
              <button type="button" className="ghost small" onClick={() => setFolderCreatorOpen(false)}>
                Close
              </button>
            </div>
            <div className="sidebar-folder-modal-body">
              <div className="sidebar-folder-modal-panel">
                <label className="sidebar-folder-modal-search">
                  <span>Choose parent folder</span>
                  <input
                    type="search"
                    placeholder="Search your folders"
                    value={folderCreatorQuery}
                    onChange={(event) => setFolderCreatorQuery(event.target.value)}
                  />
                </label>
                <div className="sidebar-folder-target-list">
                  {filteredCreateableFolderTargets.length === 0 ? (
                    <div className="sidebar-control-empty">No writable folders are available.</div>
                  ) : (
                    filteredCreateableFolderTargets.map((target) => (
                      <button
                        key={`create-target-${target.path}`}
                        type="button"
                        className={`sidebar-folder-target${folderCreatorParentPath === target.path ? " active" : ""}`}
                        onClick={() => setFolderCreatorParentPath(target.path)}
                      >
                        <span className="sidebar-option-copy">
                          <span className="sidebar-option-title">{target.name}</span>
                          <span className="sidebar-option-meta">{target.path}</span>
                        </span>
                        {folderCreatorParentPath === target.path ? <Check size={14} /> : null}
                      </button>
                    ))
                  )}
                </div>
              </div>
              <div className="sidebar-folder-modal-panel sidebar-folder-modal-form">
                <label>
                  <span>Create inside</span>
                  <div className="sidebar-folder-target-summary">{folderCreatorParentPath || "Select a parent folder"}</div>
                </label>
                <label>
                  <span>Folder name</span>
                  <input
                    value={folderCreatorName}
                    onChange={(event) => setFolderCreatorName(event.target.value)}
                    placeholder="e.g. Purification week 3"
                    autoFocus
                  />
                </label>
                <div className="sidebar-folder-modal-actions">
                  <button type="button" className="ghost" onClick={() => setFolderCreatorOpen(false)} disabled={folderCreateBusy}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="primary"
                    onClick={() => void handleCreateFolder()}
                    disabled={folderCreateBusy || !sanitizePathSegment(folderCreatorName) || !folderCreatorParentPath}
                  >
                    {folderCreateBusy ? "Creating..." : "Create folder"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </aside>
  );
}

function shouldRenderFolderNode({
  path,
  node,
  notebookRootPath,
  notebookTemplatesRootPath,
  notebookTemplatesSharedRootPath,
  currentUserId,
  ownershipScope
}: {
  path: string;
  node: FolderNode;
  notebookRootPath: string;
  notebookTemplatesRootPath: string;
  notebookTemplatesSharedRootPath: string;
  currentUserId: number | null;
  ownershipScope: NotebookOwnershipScope;
}) {
  const isRoot = path === notebookRootPath;
  const isTemplatesRoot = path === notebookTemplatesRootPath;
  const inTemplatesTree = isSameOrChildPath(path, notebookTemplatesRootPath);
  const inTemplatesSharedTree = isSameOrChildPath(path, notebookTemplatesSharedRootPath);
  if (ownershipScope === "mine") {
    if (isRoot) return true;
    if (inTemplatesSharedTree) return true;
    if (inTemplatesTree) {
      return currentUserId != null && node.ownerUserId === currentUserId;
    }
    return currentUserId != null && node.ownerUserId === currentUserId;
  }
  if (!isRoot && inTemplatesTree && !isTemplatesRoot) {
    const isOwnTemplatesTree = currentUserId != null && node.ownerUserId === currentUserId;
    if (!inTemplatesSharedTree && !isOwnTemplatesTree) {
      return false;
    }
  }
  if (!isRoot && !inTemplatesTree && node.subtreeEntryCount === 0 && node.ownerUserId !== currentUserId) {
    return false;
  }
  return true;
}

function FolderTreeNode({
  path,
  visibleTreeRootPath,
  notebookRootPath,
  notebookTemplatesRootPath,
  notebookTemplatesSharedRootPath,
  nodes,
  openFolders,
  dropTargetPath,
  canManageFolder,
  currentUserId,
  ownershipScope,
  onToggleFolder,
  onFolderDoubleClick,
  onFolderContextMenu,
  onFolderDragStart,
  onFolderDrop,
  onFolderDragOver,
  onFolderDragLeave,
  onEntryDragStart,
  onEntryDragEnd,
  onEntryMouseDown,
  onEntryContextMenu,
  selectedEntryIdSet,
  onEntryActivate,
  activeId,
  compact,
  pinnedIds,
  onTogglePin
}: FolderTreeNodeProps) {
  const node = nodes.get(path);
  if (!node) return null;

  const isTreeRoot = path === visibleTreeRootPath;
  const isRoot = path === notebookRootPath;
  const isTemplatesRoot = path === notebookTemplatesRootPath;
  const isOpen = isTreeRoot || isRoot || isTemplatesRoot ? true : (openFolders[path] ?? true);
  const canManage = canManageFolder(path, node.ownerUserId);
  if (
    !shouldRenderFolderNode({
      path,
      node,
      notebookRootPath,
      notebookTemplatesRootPath,
      notebookTemplatesSharedRootPath,
      currentUserId,
      ownershipScope
    })
  ) {
    return null;
  }
  const childPaths = Array.from(node.children).sort((a, b) => a.localeCompare(b));
  const itemCount = node.subtreeEntryCount;

  return (
    <div
      className={`folder !gap-1 !rounded-none !border-0 !bg-transparent !p-0 ${
        dropTargetPath === path ? "!rounded-md !bg-[var(--ui-active-bg)]/80" : ""
      }`}
    >
      <button
        className="folder-toggle !rounded-md !px-2 !py-1.5 !text-left !shadow-none transition-colors hover:!bg-[var(--ui-hover)]"
        type="button"
        draggable={!isRoot && !isTreeRoot && canManage}
        onContextMenu={(event) => onFolderContextMenu(event, path)}
        onDragStart={(event) => onFolderDragStart(event, path)}
        onDragOver={(event) => onFolderDragOver(path, event)}
        onDragLeave={() => onFolderDragLeave(path)}
        onDrop={(event) => void onFolderDrop(path, event)}
        onClick={() => (!isTreeRoot && !isRoot && !isTemplatesRoot ? onToggleFolder(path) : undefined)}
        onDoubleClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onFolderDoubleClick(path);
        }}
      >
        <span className="folder-caret !flex !w-6 !items-center !justify-center !text-[var(--ui-muted-soft)]">
          {isOpen ? <ChevronDown size={18} strokeWidth={2.4} /> : <ChevronRight size={18} strokeWidth={2.4} />}
        </span>
        <span className="folder-name">{node.name}</span>
        {itemCount > 0 ? <span className="folder-count">{itemCount}</span> : null}
      </button>
      {isOpen ? (
        <div className="folder-items !ml-0 !border-0 !pl-0">
          {childPaths.map((childPath) => (
            <FolderTreeNode
              key={childPath}
              path={childPath}
              visibleTreeRootPath={visibleTreeRootPath}
              notebookRootPath={notebookRootPath}
              notebookTemplatesRootPath={notebookTemplatesRootPath}
              notebookTemplatesSharedRootPath={notebookTemplatesSharedRootPath}
              nodes={nodes}
              openFolders={openFolders}
              dropTargetPath={dropTargetPath}
              canManageFolder={canManageFolder}
              currentUserId={currentUserId}
              ownershipScope={ownershipScope}
              onToggleFolder={onToggleFolder}
              onFolderDoubleClick={onFolderDoubleClick}
              onFolderContextMenu={onFolderContextMenu}
              onFolderDragStart={onFolderDragStart}
              onFolderDrop={onFolderDrop}
              onFolderDragOver={onFolderDragOver}
              onFolderDragLeave={onFolderDragLeave}
              onEntryDragStart={onEntryDragStart}
              onEntryDragEnd={onEntryDragEnd}
              onEntryMouseDown={onEntryMouseDown}
              onEntryContextMenu={onEntryContextMenu}
              selectedEntryIdSet={selectedEntryIdSet}
              onEntryActivate={onEntryActivate}
              activeId={activeId}
              compact={compact}
              pinnedIds={pinnedIds}
              onTogglePin={onTogglePin}
            />
          ))}
          {node.entries.map((entry) => (
            <SidebarEntryRow
              key={`folder-${path}-${entry.id}`}
              entry={entry}
              compact={compact}
              active={entry.id === activeId}
              selected={selectedEntryIdSet.has(entry.id)}
              pinned={pinnedIds.includes(entry.id)}
              draggable
              onMouseDown={(event) => onEntryMouseDown(entry, event)}
              onContextMenu={(event) => onEntryContextMenu(entry, event)}
              onDragStart={(event) => onEntryDragStart(event, entry.id)}
              onDragEnd={onEntryDragEnd}
              onActivate={onEntryActivate}
              onTogglePin={onTogglePin}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function SidebarEntryRow({
  entry,
  compact,
  active,
  selected,
  pinned,
  draggable = false,
  onMouseDown,
  onContextMenu,
  onDragStart,
  onDragEnd,
  onActivate,
  onTogglePin
}: SidebarEntryRowProps) {
  const badges: string[] = [];
  if (entry.isLocked) badges.push("Locked");
  if (entry.sharedPermission) badges.push(entry.sharedPermission === "write" ? "Shared (edit)" : "Shared");

  return (
    <div className={`entry-row-shell ${active ? "active" : ""} ${selected ? "selected" : ""}`}>
      <button
        className={`entry-row ${active ? "active" : ""} ${selected ? "selected" : ""}`}
        data-entry-id={entry.id}
        draggable={draggable}
        onMouseDown={onMouseDown}
        onContextMenu={onContextMenu}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onClick={(event) => onActivate(entry, event)}
      >
        <span className="entry-title">{entry.title?.trim() || `Untitled #${entry.id}`}</span>
        {!compact ? <span className="entry-date">{new Date(entry.updatedAt).toLocaleDateString()}</span> : null}
        {!compact && badges.length > 0 ? <span className="entry-badges">{badges.join(" · ")}</span> : null}
      </button>
      <button
        className={`entry-pin ${pinned ? "active" : ""}`}
        type="button"
        aria-label={pinned ? "Unpin entry" : "Pin entry"}
        title={pinned ? "Unpin" : "Pin"}
        onClick={() => onTogglePin(entry.id)}
      >
        <Pin size={12} />
      </button>
    </div>
  );
}
