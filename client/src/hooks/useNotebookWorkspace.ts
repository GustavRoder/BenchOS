import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from "react";

import {
  createEntry,
  createNotebookFolder,
  deleteEntry,
  deleteEntryAttachment,
  deleteNotebookFolder,
  downloadEntryAttachment,
  exportEntryHtml,
  fetchEntries,
  fetchEntry,
  fetchEntryAttachments,
  fetchEntryVersions,
  fetchNotebookFolders,
  fetchUsers,
  lockEntry,
  moveEntryToFolder,
  restoreEntryVersion,
  unlockEntry,
  updateEntry,
  updateNotebookFolder,
  uploadEntryAttachment,
  type EntryFilters
} from "../api";
import type { DashboardView } from "../components/DashboardNav";
import {
  buildDraftTabKey,
  buildEntrySignature,
  buildNotebookPayload,
  buildStoredNotebookTabsState,
  buildRegistryItemMap,
  createEmptyNotebookDraft,
  emptyEntry,
  filterLinkableRegistry,
  formatLinkDetails,
  getNotebookTabCapacity,
  getNotebookTabLabel,
  getVisibleNotebookTabs,
  isSameOrChildNotebookPath,
  normalizeNotebookPath,
  parseLinkDetails,
  parseStoredNotebookTabs,
  toEntryDraft,
  toEntryWidgets,
  type MoveUndoToast,
  type NotebookTab
} from "../features/notebook/notebookWorkspace";
import type { Attachment, Entry, EntryDraft, EntryVersion, NotebookFolder, RegistryItem, User, Widget } from "../types";
import { convertHeicBlobToPngBlob, isHeicImage } from "../utils/heicImage";

type UseNotebookWorkspaceOptions = {
  user: User | null;
  activeView: DashboardView;
  entries: Entry[];
  setEntries: Dispatch<SetStateAction<Entry[]>>;
  entryFilters: EntryFilters;
  registry: RegistryItem[];
  linkableRegistry: RegistryItem[];
  notebookRootPath: string;
  notebookTemplatesRootPath: string;
  notebookUnfiledFallback: string;
  onStatusChange: (status: string | null) => void;
};

type NotebookFolderTarget = {
  path: string;
  name: string;
};

export type NotebookWorkspaceController = {
  notebookUsers: User[];
  notebookFolders: NotebookFolder[];
  notebookTabs: NotebookTab[];
  activeTabKey: string | null;
  activeId: number | null;
  activeEntry: Entry | null;
  activeNotebookTab: NotebookTab | null;
  notebookTabsHydrated: boolean;
  showNotebookSplash: boolean;
  notebookIsSplash: boolean;
  draft: EntryDraft;
  versions: EntryVersion[];
  selectedVersionId: number | null;
  attachments: Attachment[];
  draftWidgets: Widget[];
  moveUndoToast: MoveUndoToast | null;
  moveUndoBusy: boolean;
  notebookTabsStripRef: RefObject<HTMLDivElement | null>;
  overflowTabsMenuRef: RefObject<HTMLDivElement | null>;
  notebookToolsOpen: boolean;
  setNotebookToolsOpen: Dispatch<SetStateAction<boolean>>;
  notebookToolsCollapsed: boolean;
  overflowTabsOpen: boolean;
  setOverflowTabsOpen: Dispatch<SetStateAction<boolean>>;
  visibleNotebookTabs: NotebookTab[];
  overflowNotebookTabs: NotebookTab[];
  referencedBy: Entry[];
  editingDisabled: boolean;
  canDeleteActiveEntry: boolean;
  linkRegistryQuery: string;
  setLinkRegistryQuery: Dispatch<SetStateAction<string>>;
  selectedLinkRegistryIds: number[];
  setSelectedLinkRegistryIds: Dispatch<SetStateAction<number[]>>;
  linkType: "uses" | "produces";
  setLinkType: Dispatch<SetStateAction<"uses" | "produces">>;
  linkDetails: string;
  setLinkDetails: Dispatch<SetStateAction<string>>;
  linkError: string | null;
  currentNotebookFolderPath: string | null;
  setCurrentNotebookFolderPath: Dispatch<SetStateAction<string | null>>;
  writableNotebookFolderTargets: NotebookFolderTarget[];
  newEntryLocationPickerOpen: boolean;
  newEntryLocationQuery: string;
  setNewEntryLocationQuery: Dispatch<SetStateAction<string>>;
  closeNewEntryLocationPicker: () => void;
  handleCreateNewEntry: () => void;
  openNotebookDraftInFolder: (path: string) => void;
  filteredLinkableRegistry: RegistryItem[];
  registryItemById: Map<number, RegistryItem>;
  undoMoveFolderLabel: string;
  setDraftTitle: (value: string) => void;
  setDraftContentHtml: (contentHtml: string) => void;
  registerEditorSnapshotProvider: (provider: (() => { contentHtml: string; widgets: Widget[] }) | null) => void;
  setDraftWidgets: Dispatch<SetStateAction<Widget[]>>;
  setDraftProject: (value: string) => void;
  setDraftTagsFromInput: (value: string) => void;
  setSelectedVersionId: Dispatch<SetStateAction<number | null>>;
  openNotebookDraftTab: (project?: string) => void;
  openNotebookEntryTab: (entry: Entry) => Promise<void>;
  openNotebookEntryById: (entryId: number) => Promise<void>;
  handleSelect: (entry: Entry) => void;
  activateNotebookTab: (tabKey: string) => void;
  closeNotebookTab: (tabKey: string) => void;
  closeAllNotebookTabs: () => void;
  handleCreateNotebookFolder: (name: string, parentPath?: string) => Promise<string | undefined>;
  handleUpdateNotebookFolder: (path: string, updates: { newName?: string; newParentPath?: string }) => Promise<string | undefined>;
  handleDeleteNotebookFolder: (path: string) => Promise<boolean>;
  handleMoveEntriesToFolder: (entryIds: number[], folderPath: string) => Promise<string | undefined>;
  handleUndoMoveEntries: () => Promise<void>;
  dismissMoveUndoToast: () => void;
  handleDuplicateEntry: () => Promise<void>;
  handleSave: () => Promise<void>;
  handleEntryAttachment: (file: File) => Promise<void>;
  handleDeleteEntryAttachment: (attachmentId: number) => Promise<void>;
  handleDeleteEntries: (entryIds: number[]) => Promise<void>;
  handleDeleteEntry: () => Promise<void>;
  handleRestoreVersion: (versionId: number) => Promise<void>;
  handleToggleLock: () => Promise<void>;
  handleDownloadEntryAttachment: (attachment: Attachment) => Promise<void>;
  handleExportEntryPdf: () => Promise<void>;
  handleDownloadEntryPdf: () => Promise<void>;
  handleAddRegistryLink: () => void;
  addRegistryLink: (registryId: number, linkTypeValue: "uses" | "produces", details?: Record<string, unknown>) => void;
  upsertRegistryUsageLink: (registryId: number, aliquotsUsed: number) => void;
  removeRegistryLink: (registryId: number, linkTypeValue: "uses" | "produces") => void;
  syncEntryAttachmentsFromExternal: (nextAttachments: Attachment[]) => void;
  refreshNotebookUsersAndFolders: () => Promise<void>;
  refreshNotebookUsers: () => Promise<void>;
  formatLinkDetails: (details: Record<string, unknown> | undefined) => string;
  getNotebookTabLabel: (tab: NotebookTab) => string;
};

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatAttachmentSize(sizeBytes?: number | null) {
  if (!sizeBytes || sizeBytes <= 0) return "Unknown size";
  if (sizeBytes < 1024) return `${sizeBytes} B`;
  if (sizeBytes < 1024 * 1024) return `${Math.round(sizeBytes / 1024)} KB`;
  return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isPreviewableImageAttachment(attachment: { fileName: string; mimeType?: string | null }) {
  const mimeType = attachment.mimeType?.toLowerCase() ?? "";
  if (mimeType.startsWith("image/")) return true;
  return /\.(heic|heif|png|jpe?g|gif|bmp|webp|tif|tiff)$/i.test(attachment.fileName);
}

function buildPrintableEntryHtml(
  html: string,
  attachments: Array<Attachment & { objectUrl: string | null }>
) {
  const attachmentMarkup = attachments.length
    ? `
      <section class="entry-export-attachments">
        <hr />
        <h2>Attachments</h2>
        ${attachments
          .map((attachment) => {
            const attachmentTitle = escapeHtml(attachment.fileName);
            const attachmentSize = escapeHtml(formatAttachmentSize(attachment.sizeBytes));
            const previewUrl = attachment.objectUrl ? escapeHtml(attachment.objectUrl) : "";
            const isImage = Boolean(isPreviewableImageAttachment(attachment) && attachment.objectUrl);
            const isPdf = attachment.mimeType === "application/pdf" && attachment.objectUrl;
            return `
              <article class="entry-export-attachment">
                <div class="entry-export-attachment-header">
                  <div>
                    <h3>${attachmentTitle}</h3>
                    <p>${escapeHtml(attachment.mimeType || "Unknown type")} · ${attachmentSize}</p>
                  </div>
                </div>
                ${attachment.objectUrl ? `<p class="entry-export-attachment-link">Local preview: <a href="${previewUrl}" target="_blank" rel="noreferrer">${attachmentTitle}</a></p>` : ""}
                ${
                  isImage
                    ? `<img class="entry-export-attachment-preview" src="${previewUrl}" alt="${attachmentTitle}" />`
                    : isPdf
                      ? `<object class="entry-export-attachment-preview" data="${previewUrl}" type="application/pdf">
                          <p>PDF preview unavailable in this browser.</p>
                        </object>`
                      : `<p class="entry-export-attachment-note">Preview unavailable. Use the notebook attachment list to download this file separately.</p>`
                }
              </article>
            `;
          })
          .join("")}
      </section>
    `
    : "";

  const printStyles = `
    <style>
      @media screen {
        body { background: #f3f4f6; }
      }
      .entry-export-attachments { margin-top: 24px; }
      .entry-export-attachment {
        page-break-inside: avoid;
        border: 1px solid #d7dde7;
        border-radius: 12px;
        padding: 14px;
        margin: 14px 0;
        background: #fff;
      }
      .entry-export-attachment-header h3 {
        margin: 0;
        font-size: 15px;
      }
      .entry-export-attachment-header p,
      .entry-export-attachment-link,
      .entry-export-attachment-note {
        margin: 6px 0 0;
        font-size: 11px;
        color: #555;
      }
      .entry-export-attachment-preview {
        display: block;
        margin-top: 10px;
        max-width: 100%;
        max-height: 720px;
        width: 100%;
        border: 1px solid #e3e7ef;
        border-radius: 10px;
        background: #fafafa;
      }
      object.entry-export-attachment-preview {
        height: 720px;
      }
    </style>
  `;

  return html.includes("</head>")
    ? html.replace("</head>", `${printStyles}</head>`).replace("</body>", `${attachmentMarkup}</body>`)
    : `${printStyles}${html}${attachmentMarkup}`;
}

export function useNotebookWorkspace(options: UseNotebookWorkspaceOptions): NotebookWorkspaceController {
  const {
    user,
    activeView,
    entries,
    setEntries,
    entryFilters,
    registry,
    linkableRegistry,
    notebookRootPath,
    notebookTemplatesRootPath,
    notebookUnfiledFallback,
    onStatusChange
  } = options;

  const [notebookUsers, setNotebookUsers] = useState<User[]>([]);
  const [notebookFolders, setNotebookFolders] = useState<NotebookFolder[]>([]);
  const [notebookTabs, setNotebookTabs] = useState<NotebookTab[]>([]);
  const [activeTabKey, setActiveTabKey] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [showNotebookSplash, setShowNotebookSplash] = useState(true);
  const [draft, setDraft] = useState<EntryDraft>(emptyEntry);
  const [draftWidgets, setDraftWidgets] = useState<Widget[]>([]);
  const [versions, setVersions] = useState<EntryVersion[]>([]);
  const [selectedVersionId, setSelectedVersionId] = useState<number | null>(null);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [moveUndoToast, setMoveUndoToast] = useState<MoveUndoToast | null>(null);
  const [moveUndoBusy, setMoveUndoBusy] = useState(false);
  const [linkRegistryQuery, setLinkRegistryQuery] = useState("");
  const [selectedLinkRegistryIds, setSelectedLinkRegistryIds] = useState<number[]>([]);
  const [linkType, setLinkType] = useState<"uses" | "produces">("uses");
  const [linkDetails, setLinkDetails] = useState("");
  const [linkError, setLinkError] = useState<string | null>(null);
  const [currentNotebookFolderPath, setCurrentNotebookFolderPath] = useState<string | null>(null);
  const [newEntryLocationPickerOpen, setNewEntryLocationPickerOpen] = useState(false);
  const [newEntryLocationQuery, setNewEntryLocationQuery] = useState("");
  const autosaveTimerRef = useRef<number | null>(null);
  const lastSavedRef = useRef<string>("");
  const latestDraftContentHtmlRef = useRef(draft.contentHtml);
  const editorSnapshotProviderRef = useRef<(() => { contentHtml: string; widgets: Widget[] }) | null>(null);
  const notebookDraftSeqRef = useRef(0);
  const activeTabKeyRef = useRef<string | null>(null);
  const overflowTabsMenuRef = useRef<HTMLDivElement | null>(null);
  const notebookTabsStripRef = useRef<HTMLDivElement | null>(null);
  const [notebookTabsStripWidth, setNotebookTabsStripWidth] = useState(0);
  const [overflowTabsOpen, setOverflowTabsOpen] = useState(false);
  const [notebookTabsHydrated, setNotebookTabsHydrated] = useState(false);
  const [notebookToolsOpen, setNotebookToolsOpen] = useState(() => {
    const stored = localStorage.getItem("labbook.notebookToolsOpen");
    if (stored === null) return true;
    return stored === "true";
  });

  const notebookTabsStorageKey = useMemo(() => {
    const scope = user ? `user:${user.id}` : "anon";
    return `labbook.notebookTabs:v2:${scope}`;
  }, [user?.id]);

  const activeNotebookTab = useMemo(
    () => notebookTabs.find((tab) => tab.key === activeTabKey) ?? null,
    [activeTabKey, notebookTabs]
  );
  const activeEntry = useMemo(() => {
    if (activeId == null) return null;
    const fromEntries = entries.find((entry) => entry.id === activeId);
    if (fromEntries) return fromEntries;
    return notebookTabs.find((tab) => tab.entryId === activeId)?.entry ?? null;
  }, [activeId, entries, notebookTabs]);
  const registryItemById = useMemo(
    () => buildRegistryItemMap(registry, linkableRegistry),
    [linkableRegistry, registry]
  );
  const filteredLinkableRegistry = useMemo(
    () => filterLinkableRegistry(linkableRegistry, linkRegistryQuery),
    [linkRegistryQuery, linkableRegistry]
  );
  const linkableRegistryIdSet = useMemo(() => new Set(linkableRegistry.map((item) => item.id)), [linkableRegistry]);
  const editingDisabled = Boolean(activeEntry?.isLocked || activeEntry?.canEdit === false);
  const canDeleteActiveEntry = Boolean(activeEntry && user && activeEntry.createdByUserId === user.id);
  const notebookIsSplash = notebookTabsHydrated ? notebookTabs.length === 0 : false;
  const notebookToolsCollapsed = !notebookIsSplash && !notebookToolsOpen;
  const writableNotebookFolderTargets = useMemo(() => {
    if (!user) return [] as NotebookFolderTarget[];
    const targetPaths = new Set<string>();
    const addPath = (value: string | null | undefined) => {
      const normalized = normalizeNotebookPath(value);
      if (!normalized || normalized === notebookRootPath) return;
      if (!isSameOrChildNotebookPath(normalized, notebookRootPath)) return;
      if (isSameOrChildNotebookPath(normalized, notebookTemplatesRootPath)) return;
      targetPaths.add(normalized);
    };

    notebookFolders.forEach((folder) => {
      if (user.role !== "admin" && folder.ownerUserId !== user.id) {
        return;
      }
      addPath(folder.path);
    });

    const firstName = user.name
      .split(/\s+/)
      .map((segment) => segment.trim())
      .find(Boolean);
    addPath(firstName ? `${notebookRootPath}/${firstName}` : notebookRootPath);

    return Array.from(targetPaths)
      .sort((left, right) => {
        const depthDiff = left.split("/").length - right.split("/").length;
        if (depthDiff !== 0) return depthDiff;
        return left.localeCompare(right);
      })
      .map((path) => ({
        path,
        name: path.split("/").pop() ?? path
      }));
  }, [notebookFolders, notebookRootPath, notebookTemplatesRootPath, user]);
  const referencedBy = useMemo(() => {
    if (!activeId) return [];
    const matcher = new RegExp(`href=["']#entry-${activeId}["']`, "i");
    return entries.filter((entry) => entry.id !== activeId && matcher.test(entry.contentHtml));
  }, [activeId, entries]);
  const undoMoveFolderLabel = moveUndoToast?.movedToProject
    ? moveUndoToast.movedToProject
        .split("/")
        .map((segment) => segment.trim())
        .filter(Boolean)
        .pop() ?? "folder"
    : "folder";
  const notebookTabCapacity = useMemo(
    () => getNotebookTabCapacity(notebookTabsStripWidth, notebookTabs.length),
    [notebookTabs.length, notebookTabsStripWidth]
  );
  const { visibleNotebookTabs, overflowNotebookTabs } = useMemo(
    () => getVisibleNotebookTabs(notebookTabs, activeTabKey, notebookTabCapacity),
    [activeTabKey, notebookTabCapacity, notebookTabs]
  );

  const syncActiveTabMeta = useCallback((tabKey: string, updates: Partial<NotebookTab>) => {
    setNotebookTabs((prev) =>
      prev.map((tab) => {
        if (tab.key !== tabKey) return tab;
        return { ...tab, ...updates };
      })
    );
  }, []);

  const loadNotebookTabSnapshot = useCallback((tab: NotebookTab) => {
    setShowNotebookSplash(false);
    setActiveTabKey(tab.key);
    activeTabKeyRef.current = tab.key;
    setActiveId(tab.entryId);
    setDraft(tab.draft);
    setDraftWidgets(tab.draftWidgets);
    setVersions(tab.versions);
    setSelectedVersionId(tab.selectedVersionId);
    setAttachments(tab.attachments);
    lastSavedRef.current = tab.lastSavedSignature;
  }, []);

  const loadNotebookEntryMeta = useCallback(
    (tabKey: string, entryId: number) => {
      fetchEntryVersions(entryId)
        .then((data) => {
          syncActiveTabMeta(tabKey, {
            versions: data,
            selectedVersionId: data[0]?.id ?? null
          });
          if (activeTabKeyRef.current === tabKey) {
            setVersions(data);
            setSelectedVersionId(data[0]?.id ?? null);
          }
        })
        .catch(() => {
          syncActiveTabMeta(tabKey, {
            versions: [],
            selectedVersionId: null
          });
          if (activeTabKeyRef.current === tabKey) {
            setVersions([]);
            setSelectedVersionId(null);
          }
        });

      fetchEntryAttachments(entryId)
        .then((files) => {
          syncActiveTabMeta(tabKey, { attachments: files });
          if (activeTabKeyRef.current === tabKey) {
            setAttachments(files);
          }
        })
        .catch(() => {
          syncActiveTabMeta(tabKey, { attachments: [] });
          if (activeTabKeyRef.current === tabKey) {
            setAttachments([]);
          }
        });
    },
    [syncActiveTabMeta]
  );

  const openNotebookEntryTab = useCallback(
    async (entry: Entry) => {
      if (!notebookTabsHydrated) return;
      setShowNotebookSplash(false);
      setOverflowTabsOpen(false);

      let resolvedEntry = entry;
      if (typeof (entry as { contentHtml?: unknown }).contentHtml !== "string") {
        try {
          resolvedEntry = await fetchEntry(entry.id);
          setEntries((prev) =>
            prev.map((item) =>
              item.id === resolvedEntry.id
                ? {
                    ...item,
                    ...resolvedEntry
                  }
                : item
            )
          );
        } catch (error) {
          onStatusChange(error instanceof Error ? error.message : "Unable to open entry.");
          return;
        }
      }

      const existingTab = notebookTabs.find((tab) => tab.entryId === entry.id);
      if (existingTab) {
        const resolvedWidgets = toEntryWidgets(resolvedEntry);
        const draftHasWidgetMarkup = /data-widget\s*=/.test(existingTab.draft.contentHtml ?? "");
        if ((existingTab.draftWidgets.length === 0 || !draftHasWidgetMarkup) && resolvedWidgets.length > 0) {
          const refreshedDraft = toEntryDraft(resolvedEntry);
          const refreshedSignature = buildEntrySignature(
            entry.id,
            buildNotebookPayload(refreshedDraft, resolvedWidgets)
          );
          const refreshedTab: NotebookTab = {
            ...existingTab,
            entry: resolvedEntry,
            draft: refreshedDraft,
            draftWidgets: resolvedWidgets,
            lastSavedSignature: refreshedSignature
          };
          setNotebookTabs((prev) => prev.map((tab) => (tab.key === existingTab.key ? refreshedTab : tab)));
          loadNotebookTabSnapshot(refreshedTab);
          return;
        }
        loadNotebookTabSnapshot(existingTab);
        return;
      }

      const draftFromEntry = toEntryDraft(resolvedEntry);
      const widgetsFromEntry = toEntryWidgets(resolvedEntry);
      const nextTab: NotebookTab = {
        key: `entry:${entry.id}`,
        entryId: entry.id,
        entry: resolvedEntry,
        draft: draftFromEntry,
        draftWidgets: widgetsFromEntry,
        versions: [],
        selectedVersionId: null,
        attachments: [],
        lastSavedSignature: buildEntrySignature(entry.id, buildNotebookPayload(draftFromEntry, widgetsFromEntry))
      };
      setNotebookTabs((prev) => [...prev, nextTab]);
      loadNotebookTabSnapshot(nextTab);
      loadNotebookEntryMeta(nextTab.key, entry.id);
    },
    [loadNotebookEntryMeta, loadNotebookTabSnapshot, notebookTabs, notebookTabsHydrated, onStatusChange, setEntries]
  );

  const openNotebookDraftTab = useCallback((project = "") => {
    if (!notebookTabsHydrated) return;
    setShowNotebookSplash(false);
    setOverflowTabsOpen(false);
    notebookDraftSeqRef.current += 1;
    const nextTab: NotebookTab = {
      key: buildDraftTabKey(notebookDraftSeqRef.current),
      entryId: null,
      entry: null,
      draft: createEmptyNotebookDraft(project),
      draftWidgets: [],
      versions: [],
      selectedVersionId: null,
      attachments: [],
      lastSavedSignature: ""
    };
    setNotebookTabs((prev) => [...prev, nextTab]);
    loadNotebookTabSnapshot(nextTab);
  }, [loadNotebookTabSnapshot, notebookTabsHydrated]);

  const closeNewEntryLocationPicker = useCallback(() => {
    setNewEntryLocationPickerOpen(false);
    setNewEntryLocationQuery("");
  }, []);

  const openNotebookDraftInFolder = useCallback(
    (path: string) => {
      const normalizedPath = normalizeNotebookPath(path);
      if (
        !normalizedPath ||
        normalizedPath === notebookRootPath ||
        !isSameOrChildNotebookPath(normalizedPath, notebookRootPath) ||
        isSameOrChildNotebookPath(normalizedPath, notebookTemplatesRootPath)
      ) {
        setNewEntryLocationPickerOpen(true);
        return;
      }
      setCurrentNotebookFolderPath(normalizedPath);
      setNewEntryLocationPickerOpen(false);
      setNewEntryLocationQuery("");
      openNotebookDraftTab(normalizedPath);
    },
    [notebookRootPath, notebookTemplatesRootPath, openNotebookDraftTab]
  );

  const handleCreateNewEntry = useCallback(() => {
    const normalizedCurrentPath = normalizeNotebookPath(currentNotebookFolderPath);
    if (
      normalizedCurrentPath &&
      normalizedCurrentPath !== notebookRootPath &&
      isSameOrChildNotebookPath(normalizedCurrentPath, notebookRootPath) &&
      !isSameOrChildNotebookPath(normalizedCurrentPath, notebookTemplatesRootPath)
    ) {
      openNotebookDraftTab(normalizedCurrentPath);
      return;
    }
    if (writableNotebookFolderTargets.length === 0) {
      onStatusChange("No writable notebook folders are available.");
      return;
    }
    setNewEntryLocationQuery("");
    setNewEntryLocationPickerOpen(true);
  }, [
    currentNotebookFolderPath,
    notebookRootPath,
    notebookTemplatesRootPath,
    onStatusChange,
    openNotebookDraftTab,
    writableNotebookFolderTargets.length
  ]);

  const openNotebookEntryById = useCallback(
    async (entryId: number) => {
      if (!Number.isFinite(entryId)) return;
      const cachedEntry = entries.find((entry) => entry.id === entryId);
      if (cachedEntry) {
        await openNotebookEntryTab(cachedEntry);
        return;
      }
      try {
        const fetchedEntry = await fetchEntry(entryId);
        setEntries((prev) => {
          if (prev.some((entry) => entry.id === fetchedEntry.id)) return prev;
          return [fetchedEntry, ...prev];
        });
        await openNotebookEntryTab(fetchedEntry);
        onStatusChange(null);
      } catch (error) {
        onStatusChange(error instanceof Error ? error.message : "Unable to open linked notebook entry.");
      }
    },
    [entries, onStatusChange, openNotebookEntryTab, setEntries]
  );

  const refreshEntries = useCallback(async () => {
    const entriesData = await fetchEntries(entryFilters);
    setEntries(entriesData);
    return entriesData;
  }, [entryFilters, setEntries]);

  const refreshNotebookUsersAndFolders = useCallback(async () => {
    const [users, folders] = await Promise.all([fetchUsers(), fetchNotebookFolders()]);
    setNotebookUsers(users);
    setNotebookFolders(folders);
  }, []);

  const refreshNotebookUsers = useCallback(async () => {
    const users = await fetchUsers();
    setNotebookUsers(users);
  }, []);

  useEffect(() => {
    latestDraftContentHtmlRef.current = draft.contentHtml;
  }, [draft.contentHtml]);

  const setDraftTitle = useCallback((value: string) => {
    setDraft((prev) => ({ ...prev, title: value }));
  }, []);

  const setDraftContentHtml = useCallback((contentHtml: string) => {
    latestDraftContentHtmlRef.current = contentHtml;
    setDraft((prev) => (prev.contentHtml === contentHtml ? prev : { ...prev, contentHtml }));
  }, []);

  const registerEditorSnapshotProvider = useCallback((provider: (() => { contentHtml: string; widgets: Widget[] }) | null) => {
    editorSnapshotProviderRef.current = provider;
  }, []);

  const persistNotebookTabsState = useCallback(() => {
    if (!user || !notebookTabsHydrated) return;
    const activeTabSnapshot = editorSnapshotProviderRef.current?.() ?? null;
    const payload = buildStoredNotebookTabsState(activeTabKey, notebookTabs, activeTabSnapshot);
    localStorage.setItem(notebookTabsStorageKey, JSON.stringify(payload));
  }, [activeTabKey, notebookTabs, notebookTabsHydrated, notebookTabsStorageKey, user]);

  const setDraftProject = useCallback((value: string) => {
    setDraft((prev) => ({ ...prev, project: value }));
  }, []);

  const setDraftTagsFromInput = useCallback((value: string) => {
    setDraft((prev) => ({
      ...prev,
      tags: value
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean)
    }));
  }, []);

  const addRegistryLinks = useCallback(
    (registryIds: number[], linkTypeValue: "uses" | "produces", details: Record<string, unknown> = {}) => {
      if (registryIds.length === 0) return;
      const dedupedIds = Array.from(new Set(registryIds)).filter((registryId) => linkableRegistryIdSet.has(registryId));
      if (dedupedIds.length === 0) {
        setLinkError("Only your own registry items can be linked.");
        return;
      }
      setDraft((prev) => {
        const filtered = (prev.registryLinks ?? []).filter(
          (link) => !(dedupedIds.includes(link.registryId) && link.linkType === linkTypeValue)
        );
        const nextLinks = dedupedIds.map((registryId) => {
          const item = registryItemById.get(registryId);
          return {
            id: 0,
            registryId,
            registryName: item?.name ?? `#${registryId}`,
            registryKind: item?.kind ?? "",
            linkType: linkTypeValue,
            details
          };
        });
        return {
          ...prev,
          registryLinks: [...filtered, ...nextLinks]
        };
      });
      setLinkError(null);
    },
    [linkableRegistryIdSet, registryItemById]
  );

  const addRegistryLink = useCallback(
    (registryId: number, linkTypeValue: "uses" | "produces", details: Record<string, unknown> = {}) => {
      addRegistryLinks([registryId], linkTypeValue, details);
    },
    [addRegistryLinks]
  );

  const upsertRegistryUsageLink = useCallback(
    (registryId: number, aliquotsUsed: number) => {
      const normalized = Number.isFinite(aliquotsUsed) && aliquotsUsed >= 0 ? Math.round(aliquotsUsed) : 0;
      setDraft((prev) => {
        const existing = (prev.registryLinks ?? []).find(
          (link) => link.registryId === registryId && link.linkType === "uses"
        );
        const mergedDetails = {
          ...(existing?.details ?? {}),
          aliquotsUsed: normalized
        };
        const filtered = (prev.registryLinks ?? []).filter(
          (link) => !(link.registryId === registryId && link.linkType === "uses")
        );
        const item = registryItemById.get(registryId);
        return {
          ...prev,
          registryLinks: [
            ...filtered,
            {
              id: existing?.id ?? 0,
              registryId,
              registryName: existing?.registryName ?? item?.name ?? `#${registryId}`,
              registryKind: existing?.registryKind ?? item?.kind ?? "",
              linkType: "uses",
              details: mergedDetails
            }
          ]
        };
      });
      setLinkError(null);
    },
    [registryItemById]
  );

  const removeRegistryLink = useCallback((registryId: number, linkTypeValue: "uses" | "produces") => {
    setDraft((prev) => ({
      ...prev,
      registryLinks: (prev.registryLinks ?? []).filter(
        (entry) => !(entry.registryId === registryId && entry.linkType === linkTypeValue)
      )
    }));
  }, []);

  const handleAddRegistryLink = useCallback(() => {
    setLinkError(null);
    if (editingDisabled) {
      setLinkError("Entry is locked.");
      return;
    }
    if (selectedLinkRegistryIds.length === 0) {
      setLinkError("Select at least one registry item.");
      return;
    }
    const validRegistryIds = selectedLinkRegistryIds.filter((registryId) => linkableRegistryIdSet.has(registryId));
    if (validRegistryIds.length === 0) {
      setLinkError("Only your own registry items can be linked.");
      return;
    }
    let details: Record<string, unknown> = {};
    try {
      details = parseLinkDetails(linkDetails);
    } catch (error) {
      setLinkError(error instanceof Error ? error.message : "Invalid details.");
      return;
    }
    addRegistryLinks(validRegistryIds, linkType, details);
    setSelectedLinkRegistryIds([]);
    setLinkRegistryQuery("");
    setLinkDetails("");
  }, [addRegistryLinks, editingDisabled, linkDetails, linkType, linkableRegistryIdSet, selectedLinkRegistryIds]);

  const activateNotebookTab = useCallback(
    (tabKey: string) => {
      if (!notebookTabsHydrated) return;
      const tab = notebookTabs.find((candidate) => candidate.key === tabKey);
      if (!tab) return;
      setOverflowTabsOpen(false);
      loadNotebookTabSnapshot(tab);
      if (tab.entryId != null && tab.versions.length === 0 && tab.attachments.length === 0) {
        loadNotebookEntryMeta(tab.key, tab.entryId);
      }
    },
    [loadNotebookEntryMeta, loadNotebookTabSnapshot, notebookTabs, notebookTabsHydrated]
  );

  const resetNotebookWorkspace = useCallback(() => {
    setNotebookTabs([]);
    setActiveTabKey(null);
    activeTabKeyRef.current = null;
    setActiveId(null);
    setDraft(emptyEntry);
    setDraftWidgets([]);
    setVersions([]);
    setSelectedVersionId(null);
    setAttachments([]);
    setShowNotebookSplash(true);
    lastSavedRef.current = "";
  }, []);

  const closeNotebookTab = useCallback(
    (tabKey: string) => {
      if (!notebookTabsHydrated) return;
      setNotebookTabs((prev) => {
        const closingIndex = prev.findIndex((tab) => tab.key === tabKey);
        if (closingIndex < 0) return prev;
        const nextTabs = prev.filter((tab) => tab.key !== tabKey);
        if (activeTabKey === tabKey) {
          const fallback = nextTabs[closingIndex] ?? nextTabs[closingIndex - 1] ?? null;
          if (fallback) {
            window.setTimeout(() => loadNotebookTabSnapshot(fallback), 0);
          } else {
            resetNotebookWorkspace();
          }
        }
        return nextTabs;
      });
    },
    [activeTabKey, loadNotebookTabSnapshot, notebookTabsHydrated, resetNotebookWorkspace]
  );

  const closeAllNotebookTabs = useCallback(() => {
    setOverflowTabsOpen(false);
    resetNotebookWorkspace();
  }, [resetNotebookWorkspace]);

  const handleCreateNotebookFolder = useCallback(
    async (name: string, parentPath?: string) => {
      try {
        const result = await createNotebookFolder({ name, parentPath });
        const folders = await fetchNotebookFolders();
        setNotebookFolders(folders);
        onStatusChange(null);
        return result.path;
      } catch (error) {
        onStatusChange(error instanceof Error ? error.message : "Unable to create folder.");
        return undefined;
      }
    },
    [onStatusChange]
  );

  const handleUpdateNotebookFolder = useCallback(
    async (path: string, updates: { newName?: string; newParentPath?: string }) => {
      try {
        const result = await updateNotebookFolder({ path, ...updates });
        const [folders, entriesData] = await Promise.all([fetchNotebookFolders(), fetchEntries(entryFilters)]);
        setNotebookFolders(folders);
        setEntries(entriesData);
        if (activeId != null) {
          const refreshed = entriesData.find((entry) => entry.id === activeId);
          if (refreshed) {
            setDraft((prev) => ({ ...prev, project: refreshed.project ?? prev.project }));
          }
        }
        onStatusChange(null);
        return result.path;
      } catch (error) {
        onStatusChange(error instanceof Error ? error.message : "Unable to update folder.");
        return undefined;
      }
    },
    [activeId, entryFilters, onStatusChange, setEntries]
  );

  const handleDeleteNotebookFolder = useCallback(
    async (path: string) => {
      try {
        await deleteNotebookFolder(path);
        const folders = await fetchNotebookFolders();
        setNotebookFolders(folders);
        onStatusChange(null);
        return true;
      } catch (error) {
        onStatusChange(error instanceof Error ? error.message : "Unable to delete folder.");
        return false;
      }
    },
    [onStatusChange]
  );

  const handleMoveEntriesToFolder = useCallback(
    async (entryIds: number[], folderPath: string) => {
      const uniqueIds = Array.from(new Set(entryIds.filter((entryId) => Number.isFinite(entryId) && entryId > 0)));
      if (uniqueIds.length === 0) return undefined;
      try {
        const previousProjects: Record<number, string> = {};
        uniqueIds.forEach((entryId) => {
          const previousProject = entries.find((entry) => entry.id === entryId)?.project?.trim() || "";
          previousProjects[entryId] = previousProject || notebookUnfiledFallback;
        });
        const moveResults = await Promise.all(uniqueIds.map((entryId) => moveEntryToFolder(entryId, folderPath)));
        const changedEntryIds = uniqueIds.filter((entryId, index) => {
          const before = (previousProjects[entryId] || notebookUnfiledFallback).trim().toLowerCase();
          const after = (moveResults[index]?.project || "").trim().toLowerCase();
          return before !== after;
        });
        const [entriesData, folders] = await Promise.all([fetchEntries(entryFilters), fetchNotebookFolders()]);
        setEntries(entriesData);
        setNotebookFolders(folders);
        if (activeId != null) {
          const activeIndex = uniqueIds.findIndex((entryId) => entryId === activeId);
          if (activeIndex >= 0) {
            const nextProject = moveResults[activeIndex]?.project;
            if (nextProject) {
              setDraft((prev) => ({ ...prev, project: nextProject }));
            }
          }
        }
        if (changedEntryIds.length > 0) {
          const undoProjects = changedEntryIds.reduce<Record<number, string>>((acc, entryId) => {
            acc[entryId] = previousProjects[entryId] || notebookUnfiledFallback;
            return acc;
          }, {});
          setMoveUndoToast({
            token: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
            entryIds: changedEntryIds,
            previousProjects: undoProjects,
            movedToProject: moveResults[0]?.project || folderPath
          });
        } else {
          setMoveUndoToast(null);
        }
        onStatusChange(null);
        return moveResults[0]?.project;
      } catch (error) {
        onStatusChange(error instanceof Error ? error.message : "Unable to move entries.");
        return undefined;
      }
    },
    [activeId, entries, entryFilters, notebookUnfiledFallback, onStatusChange, setEntries]
  );

  const handleUndoMoveEntries = useCallback(async () => {
    if (!moveUndoToast || moveUndoBusy) return;
    setMoveUndoBusy(true);
    try {
      await Promise.all(
        moveUndoToast.entryIds.map((entryId) =>
          moveEntryToFolder(entryId, moveUndoToast.previousProjects[entryId] || notebookUnfiledFallback)
        )
      );
      const [entriesData, folders] = await Promise.all([fetchEntries(entryFilters), fetchNotebookFolders()]);
      setEntries(entriesData);
      setNotebookFolders(folders);
      if (activeId != null && moveUndoToast.previousProjects[activeId]) {
        setDraft((prev) => ({ ...prev, project: moveUndoToast.previousProjects[activeId] }));
      }
      setMoveUndoToast(null);
      onStatusChange("Move undone.");
    } catch (error) {
      onStatusChange(error instanceof Error ? error.message : "Unable to undo move.");
    } finally {
      setMoveUndoBusy(false);
    }
  }, [activeId, entryFilters, moveUndoBusy, moveUndoToast, notebookUnfiledFallback, onStatusChange, setEntries]);

  const dismissMoveUndoToast = useCallback(() => {
    setMoveUndoToast(null);
  }, []);

  const handleDuplicateEntry = useCallback(async () => {
    if (!activeEntry) return;
    try {
      const base = buildNotebookPayload(draft, draftWidgets);
      const payload = {
        ...base,
        title: `${activeEntry.title} (copy)`
      };
      const result = await createEntry(payload);
      const entriesData = await fetchEntries(entryFilters);
      setEntries(entriesData);
      const next = entriesData.find((entry) => entry.id === result.id) ?? entriesData[0];
      if (next) {
        await openNotebookEntryTab(next);
      }
    } catch {
      onStatusChange("Unable to duplicate entry.");
    }
  }, [activeEntry, draft, draftWidgets, entryFilters, onStatusChange, openNotebookEntryTab, setEntries]);

  const handleSave = useCallback(async () => {
    if (activeEntry?.isLocked) {
      onStatusChange("Entry is locked.");
      return;
    }
    if (activeEntry?.canEdit === false) {
      onStatusChange("No permission to edit this entry.");
      return;
    }
    const liveSnapshot = editorSnapshotProviderRef.current?.() ?? null;
    const payload = buildNotebookPayload(
      {
        ...draft,
        contentHtml: liveSnapshot?.contentHtml ?? latestDraftContentHtmlRef.current
      },
      liveSnapshot?.widgets ?? draftWidgets
    );
    if (!payload.title.trim()) {
      onStatusChange("Title is required.");
      return;
    }
    if (!payload.contentHtml.trim()) {
      onStatusChange("Entry needs content.");
      return;
    }
    onStatusChange("Saving...");
    try {
      if (activeEntry) {
        await updateEntry(activeEntry.id, payload);
        const signature = buildEntrySignature(activeEntry.id, payload);
        lastSavedRef.current = signature;
        if (activeTabKey) {
          syncActiveTabMeta(activeTabKey, { lastSavedSignature: signature });
        }
      } else {
        const result = await createEntry(payload);
        setActiveId(result.id);
        const signature = buildEntrySignature(result.id, payload);
        lastSavedRef.current = signature;
        if (activeTabKey) {
          const nextKey = `entry:${result.id}`;
          setNotebookTabs((prev) =>
            prev.map((tab) =>
              tab.key === activeTabKey
                ? {
                    ...tab,
                    key: nextKey,
                    entryId: result.id,
                    lastSavedSignature: signature
                  }
                : tab
            )
          );
          setActiveTabKey(nextKey);
          activeTabKeyRef.current = nextKey;
        }
      }
      setDraft((prev) => (prev.contentHtml === payload.contentHtml ? prev : { ...prev, contentHtml: payload.contentHtml }));
      setDraftWidgets(payload.widgets);
      const entriesData = await refreshEntries();
      if (activeEntry) {
        const updated = await fetchEntryVersions(activeEntry.id);
        setVersions(updated);
        setSelectedVersionId(updated[0]?.id ?? null);
        const files = await fetchEntryAttachments(activeEntry.id);
        setAttachments(files);
      } else if (activeId != null) {
        const refreshed = entriesData.find((entry) => entry.id === activeId);
        if (refreshed) {
          setNotebookTabs((prev) =>
            prev.map((tab) => (tab.entryId === refreshed.id ? { ...tab, entry: refreshed } : tab))
          );
        }
      }
      onStatusChange("Saved.");
    } catch (error) {
      onStatusChange(error instanceof Error ? `Save failed: ${error.message}` : "Save failed.");
    }
  }, [activeEntry, activeId, activeTabKey, draft, draftWidgets, onStatusChange, refreshEntries, syncActiveTabMeta]);

  const handleEntryAttachment = useCallback(
    async (file: File) => {
      if (!activeEntry) return;
      if (activeEntry.canEdit === false) {
        onStatusChange("No permission to edit this entry.");
        return;
      }
      if (activeEntry.isLocked) {
        onStatusChange("Entry is locked.");
        return;
      }
      await uploadEntryAttachment(activeEntry.id, file);
      const files = await fetchEntryAttachments(activeEntry.id);
      setAttachments(files);
      if (activeTabKeyRef.current) {
        syncActiveTabMeta(activeTabKeyRef.current, { attachments: files });
      }
    },
    [activeEntry, onStatusChange, syncActiveTabMeta]
  );

  const handleDeleteEntryAttachment = useCallback(
    async (attachmentId: number) => {
      if (!activeEntry) return;
      if (activeEntry.canEdit === false) {
        onStatusChange("No permission to edit this entry.");
        return;
      }
      if (activeEntry.isLocked) {
        onStatusChange("Entry is locked.");
        return;
      }
      await deleteEntryAttachment(activeEntry.id, attachmentId);
      const files = await fetchEntryAttachments(activeEntry.id);
      setAttachments(files);
      if (activeTabKeyRef.current) {
        syncActiveTabMeta(activeTabKeyRef.current, { attachments: files });
      }
    },
    [activeEntry, onStatusChange, syncActiveTabMeta]
  );

  const handleDeleteEntries = useCallback(
    async (entryIds: number[]) => {
      const uniqueIds = Array.from(new Set(entryIds.filter((entryId) => Number.isFinite(entryId) && entryId > 0)));
      if (uniqueIds.length === 0) return;
      const targetEntries = uniqueIds
        .map((entryId) => entries.find((entry) => entry.id === entryId))
        .filter((entry): entry is Entry => Boolean(entry));
      if (targetEntries.length === 0) return;
      if (!user) {
        onStatusChange("Only signed-in users can delete entries.");
        return;
      }
      const deletableEntries = targetEntries.filter(
        (entry) => entry.createdByUserId === user.id && entry.canEdit !== false && !entry.isLocked
      );
      if (deletableEntries.length === 0) {
        onStatusChange(
          targetEntries.length === 1
            ? "Only the entry creator can delete this entry."
            : "You can only delete entries that you created and can edit."
        );
        return;
      }
      const blockedCount = targetEntries.length - deletableEntries.length;
      const confirmMessage =
        deletableEntries.length === 1
          ? `Delete entry "${deletableEntries[0].title}"? This cannot be undone.`
          : `Delete ${deletableEntries.length} entries? This cannot be undone.`;
      const confirmed = window.confirm(confirmMessage);
      if (!confirmed) return;
      onStatusChange("Deleting...");
      try {
        await Promise.all(deletableEntries.map((entry) => deleteEntry(entry.id)));
        const deletedIdSet = new Set(deletableEntries.map((entry) => entry.id));
        setNotebookTabs((prev) => {
          const nextTabs = prev.filter((tab) => !(tab.entryId != null && deletedIdSet.has(tab.entryId)));
          const currentActiveKey = activeTabKeyRef.current;
          if (!currentActiveKey) return nextTabs;
          const removedActiveIndex = prev.findIndex(
            (tab) => tab.key === currentActiveKey && tab.entryId != null && deletedIdSet.has(tab.entryId)
          );
          if (removedActiveIndex < 0) return nextTabs;
          const fallback = nextTabs[removedActiveIndex] ?? nextTabs[removedActiveIndex - 1] ?? null;
          if (fallback) {
            window.setTimeout(() => loadNotebookTabSnapshot(fallback), 0);
          } else {
            resetNotebookWorkspace();
          }
          return nextTabs;
        });
        const entriesData = await refreshEntries();
        if (activeId != null && !deletedIdSet.has(activeId)) {
          const nextActive = entriesData.find((entry) => entry.id === activeId) ?? entriesData[0];
          if (nextActive && nextActive.id !== activeId) {
            await openNotebookEntryTab(nextActive);
          }
        }
        const deletedCount = deletableEntries.length;
        if (deletedCount === 1) {
          const deletedTitle = deletableEntries[0].title?.trim() || `#${deletableEntries[0].id}`;
          onStatusChange(
            blockedCount > 0 ? `Entry "${deletedTitle}" deleted. ${blockedCount} skipped.` : `Entry "${deletedTitle}" deleted.`
          );
        } else {
          onStatusChange(
            blockedCount > 0 ? `${deletedCount} entries deleted. ${blockedCount} skipped.` : `${deletedCount} entries deleted.`
          );
        }
      } catch {
        onStatusChange("Delete failed.");
      }
    },
    [activeId, entries, loadNotebookTabSnapshot, onStatusChange, openNotebookEntryTab, refreshEntries, resetNotebookWorkspace, user]
  );

  const handleDeleteEntry = useCallback(async () => {
    if (!activeEntry) return;
    await handleDeleteEntries([activeEntry.id]);
  }, [activeEntry, handleDeleteEntries]);

  const handleRestoreVersion = useCallback(
    async (versionId: number) => {
      if (!activeEntry) return;
      if (activeEntry.canEdit === false) {
        onStatusChange("No permission to edit this entry.");
        return;
      }
      if (activeEntry.isLocked) {
        onStatusChange("Entry is locked.");
        return;
      }
      await restoreEntryVersion(activeEntry.id, versionId);
      const entriesData = await refreshEntries();
      const updated = await fetchEntryVersions(activeEntry.id);
      setVersions(updated);
      setSelectedVersionId(updated[0]?.id ?? null);
      const refreshed = entriesData.find((entry) => entry.id === activeEntry.id);
      if (refreshed) {
        setDraft(toEntryDraft(refreshed));
        setDraftWidgets(toEntryWidgets(refreshed));
      }
    },
    [activeEntry, onStatusChange, refreshEntries]
  );

  const handleToggleLock = useCallback(async () => {
    if (!activeEntry) return;
    if (activeEntry.canEdit === false) {
      onStatusChange("No permission to edit this entry.");
      return;
    }
    try {
      if (activeEntry.isLocked) {
        await unlockEntry(activeEntry.id);
        onStatusChange("Entry unlocked.");
      } else {
        await lockEntry(activeEntry.id);
        onStatusChange("Entry locked.");
      }
      await refreshEntries();
    } catch {
      onStatusChange("Unable to update lock.");
    }
  }, [activeEntry, onStatusChange, refreshEntries]);

  const handleDownloadEntryAttachment = useCallback(
    async (attachment: Attachment) => {
      if (!activeEntry) {
        onStatusChange("Select an entry to download.");
        return;
      }
      try {
        const blob = await downloadEntryAttachment(activeEntry.id, attachment.id);
        downloadBlob(blob, attachment.fileName);
      } catch {
        onStatusChange("Download failed.");
      }
    },
    [activeEntry, onStatusChange]
  );

  const handleExportEntryPdf = useCallback(async () => {
    if (!activeEntry) {
      onStatusChange("Select an entry to export.");
      return;
    }
    try {
      const html = await exportEntryHtml(activeEntry.id);
      const attachmentFiles = attachments.length > 0 ? attachments : await fetchEntryAttachments(activeEntry.id);
      const attachmentPreviews = await Promise.all(
        attachmentFiles.map(async (attachment) => {
          try {
            const blob = await downloadEntryAttachment(activeEntry.id, attachment.id);
            const previewBlob = isHeicImage(attachment) ? await convertHeicBlobToPngBlob(blob) : blob;
            return { ...attachment, objectUrl: URL.createObjectURL(previewBlob) };
          } catch {
            return { ...attachment, objectUrl: null };
          }
        })
      );
      const popup = window.open("", "_blank");
      if (!popup) {
        onStatusChange("Popup blocked. Allow popups to export.");
        attachmentPreviews.forEach((attachment) => {
          if (attachment.objectUrl) URL.revokeObjectURL(attachment.objectUrl);
        });
        return;
      }
      popup.document.open();
      popup.document.write(buildPrintableEntryHtml(html, attachmentPreviews));
      popup.document.close();
      popup.focus();
      window.setTimeout(() => popup.print(), 250);
      popup.addEventListener(
        "afterprint",
        () => {
          attachmentPreviews.forEach((attachment) => {
            if (attachment.objectUrl) URL.revokeObjectURL(attachment.objectUrl);
          });
          popup.close();
        },
        { once: true }
      );
    } catch {
      onStatusChange("Export failed.");
    }
  }, [activeEntry, attachments, onStatusChange]);

  const handleDownloadEntryPdf = useCallback(async () => {
    if (!activeEntry) {
      onStatusChange("Select an entry to download.");
      return;
    }
    try {
      const html = await exportEntryHtml(activeEntry.id);
      const attachmentFiles = attachments.length > 0 ? attachments : await fetchEntryAttachments(activeEntry.id);
      const attachmentPreviews = await Promise.all(
        attachmentFiles.map(async (attachment) => {
          try {
            const blob = await downloadEntryAttachment(activeEntry.id, attachment.id);
            const previewBlob = isHeicImage(attachment) ? await convertHeicBlobToPngBlob(blob) : blob;
            return { ...attachment, objectUrl: URL.createObjectURL(previewBlob) };
          } catch {
            return { ...attachment, objectUrl: null };
          }
        })
      );
      const popup = window.open("", "_blank");
      if (!popup) {
        onStatusChange("Popup blocked. Allow popups to download the PDF.");
        attachmentPreviews.forEach((attachment) => {
          if (attachment.objectUrl) URL.revokeObjectURL(attachment.objectUrl);
        });
        return;
      }
      popup.document.open();
      popup.document.write(buildPrintableEntryHtml(html, attachmentPreviews));
      popup.document.close();
      popup.focus();
      window.setTimeout(() => popup.print(), 250);
      popup.addEventListener(
        "afterprint",
        () => {
          attachmentPreviews.forEach((attachment) => {
            if (attachment.objectUrl) URL.revokeObjectURL(attachment.objectUrl);
          });
          popup.close();
        },
        { once: true }
      );
    } catch {
      onStatusChange("Download failed.");
    }
  }, [activeEntry, attachments, onStatusChange]);

  const syncEntryAttachmentsFromExternal = useCallback(
    (nextAttachments: Attachment[]) => {
      setAttachments(nextAttachments);
      if (activeTabKeyRef.current) {
        syncActiveTabMeta(activeTabKeyRef.current, { attachments: nextAttachments });
      }
    },
    [syncActiveTabMeta]
  );

  const handleSelect = useCallback((entry: Entry) => {
    void openNotebookEntryTab(entry);
  }, [openNotebookEntryTab]);

  useEffect(() => {
    localStorage.setItem("labbook.notebookToolsOpen", String(notebookToolsOpen));
  }, [notebookToolsOpen]);

  useEffect(() => {
    activeTabKeyRef.current = activeTabKey;
  }, [activeTabKey]);

  useEffect(() => {
    const element = notebookTabsStripRef.current;
    if (!element) return;

    const updateWidth = () => {
      setNotebookTabsStripWidth(element.clientWidth);
    };

    updateWidth();

    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(() => updateWidth());
      observer.observe(element);
      return () => observer.disconnect();
    }

    window.addEventListener("resize", updateWidth);
    return () => window.removeEventListener("resize", updateWidth);
  }, [activeView, notebookTabs.length]);

  useEffect(() => {
    if (!overflowTabsOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (target && overflowTabsMenuRef.current?.contains(target)) return;
      setOverflowTabsOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOverflowTabsOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [overflowTabsOpen]);

  useEffect(() => {
    if (!moveUndoToast) return;
    const activeToken = moveUndoToast.token;
    const timeout = window.setTimeout(() => {
      setMoveUndoToast((current) => (current?.token === activeToken ? null : current));
    }, 12000);
    return () => window.clearTimeout(timeout);
  }, [moveUndoToast]);

  useEffect(() => {
    if (!user) {
      setNotebookUsers([]);
      setNotebookFolders([]);
      setCurrentNotebookFolderPath(null);
      setNewEntryLocationPickerOpen(false);
      setNewEntryLocationQuery("");
      return;
    }
    Promise.allSettled([fetchUsers(), fetchNotebookFolders()]).then((results) => {
      const [usersResult, foldersResult] = results;
      if (usersResult.status === "fulfilled") {
        setNotebookUsers(usersResult.value);
      } else {
        setNotebookUsers([]);
      }
      if (foldersResult.status === "fulfilled") {
        setNotebookFolders(foldersResult.value);
      } else {
        setNotebookFolders([]);
      }
      if (usersResult.status === "rejected" || foldersResult.status === "rejected") {
        onStatusChange("Notebook folders are partially unavailable.");
      }
    });
  }, [onStatusChange, user]);

  useEffect(() => {
    if (!user) {
      setNotebookTabsHydrated(false);
      resetNotebookWorkspace();
      return;
    }

    const stored = parseStoredNotebookTabs(localStorage.getItem(notebookTabsStorageKey));
    const restoredTabs: NotebookTab[] = stored.tabs.map((tab) => ({
      key: tab.key,
      entryId: tab.entryId,
      entry: null,
      draft: tab.draft,
      draftWidgets: tab.draftWidgets,
      versions: [],
      selectedVersionId: null,
      attachments: [],
      lastSavedSignature: tab.lastSavedSignature
    }));

    if (restoredTabs.length === 0) {
      resetNotebookWorkspace();
      setNotebookTabsHydrated(true);
      return;
    }

    setNotebookTabs(restoredTabs);
    const preferredTab = stored.activeTabKey ? restoredTabs.find((tab) => tab.key === stored.activeTabKey) ?? null : null;
    const initialTab = preferredTab ?? restoredTabs[0] ?? null;
    if (initialTab) {
      loadNotebookTabSnapshot(initialTab);
      if (initialTab.entryId != null) {
        loadNotebookEntryMeta(initialTab.key, initialTab.entryId);
      }
    }
    setNotebookTabsHydrated(true);
  }, [loadNotebookEntryMeta, loadNotebookTabSnapshot, notebookTabsStorageKey, resetNotebookWorkspace, user]);

  useEffect(() => {
    persistNotebookTabsState();
  }, [persistNotebookTabsState]);

  useEffect(() => {
    if (!user || !notebookTabsHydrated) return;
    const handlePersist = () => {
      persistNotebookTabsState();
    };
    window.addEventListener("pagehide", handlePersist);
    window.addEventListener("beforeunload", handlePersist);
    return () => {
      window.removeEventListener("pagehide", handlePersist);
      window.removeEventListener("beforeunload", handlePersist);
    };
  }, [notebookTabsHydrated, persistNotebookTabsState, user]);

  useEffect(() => {
    setNotebookTabs((prev) => {
      let changed = false;
      const next = prev.map((tab) => {
        if (tab.entryId == null) return tab;
        const matched = entries.find((entry) => entry.id === tab.entryId) ?? tab.entry;
        if (matched === tab.entry) return tab;
        changed = true;
        return { ...tab, entry: matched };
      });
      return changed ? next : prev;
    });
  }, [entries]);

  useEffect(() => {
    if (!notebookTabsHydrated) {
      return;
    }

    if (entries.length === 0) {
      setNotebookTabs((prev) =>
        prev.map((tab) =>
          tab.entryId == null
            ? tab
            : {
                ...tab,
                entry: null
              }
        )
      );
      if (notebookTabs.length === 0) {
        setShowNotebookSplash(true);
        setActiveId(null);
        setDraft(emptyEntry);
        setDraftWidgets([]);
        setVersions([]);
        setSelectedVersionId(null);
        setAttachments([]);
        lastSavedRef.current = "";
      }
      return;
    }

    if (activeId === null) {
      return;
    }
    const nextActive = entries.find((entry) => entry.id === activeId) ?? entries[0];
    if (!nextActive) return;
    if (nextActive.id !== activeId) {
      void openNotebookEntryTab(nextActive);
    }
  }, [activeId, entries, notebookTabs.length, notebookTabsHydrated, openNotebookEntryTab]);

  useEffect(() => {
    if (!activeTabKey) return;
    setNotebookTabs((prev) =>
      prev.map((tab) => {
        if (tab.key !== activeTabKey) return tab;
        return {
          ...tab,
          entryId: activeId,
          entry: activeEntry,
          draft,
          draftWidgets,
          versions,
          selectedVersionId,
          attachments,
          lastSavedSignature: lastSavedRef.current
        };
      })
    );
  }, [activeEntry, activeId, activeTabKey, attachments, draft, draftWidgets, selectedVersionId, versions]);

  useEffect(() => {
    setLinkError(null);
    setSelectedLinkRegistryIds([]);
    setLinkRegistryQuery("");
  }, [activeId, activeTabKey]);

  useEffect(() => {
    if (overflowNotebookTabs.length === 0) {
      setOverflowTabsOpen(false);
    }
  }, [overflowNotebookTabs.length]);

  useEffect(() => {
    if (!user || activeView !== "notebook") return;
    if (activeEntry?.isLocked || activeEntry?.canEdit === false) return;
    if (showNotebookSplash) return;
    const liveSnapshot = editorSnapshotProviderRef.current?.() ?? null;
    const payload = buildNotebookPayload(
      {
        ...draft,
        contentHtml: liveSnapshot?.contentHtml ?? latestDraftContentHtmlRef.current
      },
      liveSnapshot?.widgets ?? draftWidgets
    );
    if (!payload.title || !payload.contentHtml) return;
    const signature = buildEntrySignature(activeId, payload);
    if (signature === lastSavedRef.current) return;
    if (autosaveTimerRef.current) {
      window.clearTimeout(autosaveTimerRef.current);
    }
    autosaveTimerRef.current = window.setTimeout(async () => {
      try {
        onStatusChange("Saving...");
        if (activeEntry) {
          await updateEntry(activeEntry.id, payload);
          lastSavedRef.current = signature;
          if (activeTabKey) {
            syncActiveTabMeta(activeTabKey, { lastSavedSignature: signature });
          }
        } else {
          const result = await createEntry(payload);
          setActiveId(result.id);
          const nextSignature = buildEntrySignature(result.id, payload);
          lastSavedRef.current = nextSignature;
          if (activeTabKey) {
            const nextKey = `entry:${result.id}`;
            setNotebookTabs((prev) =>
              prev.map((tab) =>
                tab.key === activeTabKey
                  ? {
                      ...tab,
                      key: nextKey,
                      entryId: result.id,
                      lastSavedSignature: nextSignature
                    }
                  : tab
              )
            );
            setActiveTabKey(nextKey);
            activeTabKeyRef.current = nextKey;
          }
        }
        setDraft((prev) => (prev.contentHtml === payload.contentHtml ? prev : { ...prev, contentHtml: payload.contentHtml }));
        setDraftWidgets(payload.widgets);
        await refreshEntries();
        if (activeEntry) {
          const updated = await fetchEntryVersions(activeEntry.id);
          setVersions(updated);
          setSelectedVersionId(updated[0]?.id ?? null);
        }
        onStatusChange("Saved.");
      } catch (error) {
        onStatusChange(error instanceof Error ? `Auto-save failed: ${error.message}` : "Auto-save failed.");
      }
    }, 5000);

    return () => {
      if (autosaveTimerRef.current) {
        window.clearTimeout(autosaveTimerRef.current);
      }
    };
  }, [activeEntry, activeId, activeTabKey, activeView, draft, draftWidgets, onStatusChange, refreshEntries, showNotebookSplash, syncActiveTabMeta, user]);

  return {
    notebookUsers,
    notebookFolders,
    notebookTabs,
    activeTabKey,
    activeId,
    activeEntry,
    activeNotebookTab,
    notebookTabsHydrated,
    showNotebookSplash,
    notebookIsSplash,
    draft,
    versions,
    selectedVersionId,
    attachments,
    draftWidgets,
    moveUndoToast,
    moveUndoBusy,
    notebookTabsStripRef,
    overflowTabsMenuRef,
    notebookToolsOpen,
    setNotebookToolsOpen,
    notebookToolsCollapsed,
    overflowTabsOpen,
    setOverflowTabsOpen,
    visibleNotebookTabs,
    overflowNotebookTabs,
    referencedBy,
    editingDisabled,
    canDeleteActiveEntry,
    linkRegistryQuery,
    setLinkRegistryQuery,
    selectedLinkRegistryIds,
    setSelectedLinkRegistryIds,
    linkType,
    setLinkType,
    linkDetails,
    setLinkDetails,
    linkError,
    currentNotebookFolderPath,
    setCurrentNotebookFolderPath,
    writableNotebookFolderTargets,
    newEntryLocationPickerOpen,
    newEntryLocationQuery,
    setNewEntryLocationQuery,
    closeNewEntryLocationPicker,
    handleCreateNewEntry,
    openNotebookDraftInFolder,
    filteredLinkableRegistry,
    registryItemById,
    undoMoveFolderLabel,
    setDraftTitle,
    setDraftContentHtml,
    registerEditorSnapshotProvider,
    setDraftWidgets,
    setDraftProject,
    setDraftTagsFromInput,
    setSelectedVersionId,
    openNotebookDraftTab,
    openNotebookEntryTab,
    openNotebookEntryById,
    handleSelect,
    activateNotebookTab,
    closeNotebookTab,
    closeAllNotebookTabs,
    handleCreateNotebookFolder,
    handleUpdateNotebookFolder,
    handleDeleteNotebookFolder,
    handleMoveEntriesToFolder,
    handleUndoMoveEntries,
    dismissMoveUndoToast,
    handleDuplicateEntry,
    handleSave,
    handleEntryAttachment,
    handleDeleteEntryAttachment,
    handleDeleteEntries,
    handleDeleteEntry,
    handleRestoreVersion,
    handleToggleLock,
    handleDownloadEntryAttachment,
    handleExportEntryPdf,
    handleDownloadEntryPdf,
    handleAddRegistryLink,
    addRegistryLink,
    upsertRegistryUsageLink,
    removeRegistryLink,
    syncEntryAttachmentsFromExternal,
    refreshNotebookUsersAndFolders,
    refreshNotebookUsers,
    formatLinkDetails,
    getNotebookTabLabel
  };
}
