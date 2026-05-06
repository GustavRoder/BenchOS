import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { BookOpen, Check, ChevronDown, Database, Download, Folder, Search, Trash2, Upload, X } from "lucide-react";

import { fetchAuthenticatedBlob } from "../../api";
import Editor from "../../components/Editor";
import type { NotebookWorkspaceController } from "../../hooks/useNotebookWorkspace";
import { extractNotebookDividerSections } from "./notebookDividers";
import type { NotebookDividerVariant } from "./notebookDividerPreferences";
import type { Attachment, Entry, RegistryItem, Widget } from "../../types";
import { convertHeicBlobToPngBlob, isHeicImage } from "../../utils/heicImage";

type NotebookViewProps = {
  notebook: NotebookWorkspaceController;
  entries: Entry[];
  registry: RegistryItem[];
  notebookNavHint: string;
  defaultDividerVariant: NotebookDividerVariant;
  onCreateRegistry: (item: Omit<RegistryItem, "id" | "createdAt">) => Promise<{ id: number }>;
  onCreateRegistryFromWidget: (widget: Widget) => Promise<{ registryId: number; widget: Widget | null }>;
  onOpenEntryImport: () => void;
  onCreateNewEntry: () => void;
};

function BenchlingEntryTags({ tags }: { tags: string[] }) {
  if (tags.length === 0) return null;
  return (
    <div className="benchling-entry-tags">
      {tags.map((tag) => (
        <span key={tag} className="benchling-tag">{tag}</span>
      ))}
    </div>
  );
}

function BenchlingLinkedItems({ links, registryItemById }: {
  links: { registryId: number; registryName?: string; registryKind?: string; linkType: string }[];
  registryItemById: Map<number, RegistryItem>;
}) {
  if (links.length === 0) return <div className="empty">No linked items.</div>;
  return (
    <div>
      {links.map((link) => {
        const item = registryItemById.get(link.registryId);
        const name = link.registryName || item?.name || `#${link.registryId}`;
        const kind = link.registryKind || item?.kind || "";
        return (
          <div key={`${link.registryId}-${link.linkType}`} className="benchling-linked-item">
            <div className="benchling-linked-item-icon">
              <Database size={12} />
            </div>
            <div className="benchling-linked-item-text">
              <div className="benchling-linked-item-title">{name}</div>
              <div className="benchling-linked-item-sub">Registry &middot; {kind}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function BenchlingActivityFeed({ entry, versions }: { entry: Entry; versions: { id: number; title: string; createdAt: string }[] }) {
  const items = versions.slice(0, 5).map((v) => ({
    id: v.id,
    text: `Saved version: ${v.title}`,
    time: new Date(v.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" }) +
      " \u00b7 " +
      new Date(v.createdAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
  }));
  if (items.length === 0) {
    return <div className="empty">No activity yet.</div>;
  }
  return (
    <div>
      {items.map((item) => (
        <div key={item.id} className="benchling-activity-item">
          <div className="benchling-activity-dot" />
          <div>
            <div className="benchling-activity-text">{item.text}</div>
            <div className="benchling-activity-time">{item.time}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

function isPreviewableImageAttachment(attachment: Attachment) {
  const mimeType = attachment.mimeType?.toLowerCase() ?? "";
  if (mimeType.startsWith("image/")) return true;
  return /\.(heic|heif|png|jpe?g|gif|bmp|webp|tif|tiff)$/i.test(attachment.fileName);
}

function isPdfAttachment(attachment: Attachment) {
  const mimeType = attachment.mimeType?.toLowerCase() ?? "";
  return mimeType === "application/pdf" || /\.pdf$/i.test(attachment.fileName);
}

function NotebookAttachmentPreview({ attachment }: { attachment: Attachment | null }) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  useEffect(() => {
    if (!attachment || (!isPreviewableImageAttachment(attachment) && !isPdfAttachment(attachment))) {
      setPreviewUrl(null);
      setPreviewError(null);
      return;
    }

    let active = true;
    let objectUrl: string | null = null;
    setPreviewUrl(null);
    setPreviewError(null);

    fetchAuthenticatedBlob(attachment.fileUrl)
      .then(async (blob) => {
        if (!active) return;
        const previewBlob = isHeicImage(attachment) ? await convertHeicBlobToPngBlob(blob) : blob;
        if (!active) return;
        objectUrl = URL.createObjectURL(previewBlob);
        setPreviewUrl(objectUrl);
      })
      .catch((error) => {
        if (!active) return;
        setPreviewError(error instanceof Error ? error.message : "Preview unavailable.");
      });

    return () => {
      active = false;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [attachment]);

  if (!attachment) return null;

  return (
    <div className="notebook-attachment-preview">
      <div className="notebook-attachment-preview-header">
        <strong>{attachment.fileName}</strong>
        <span>{attachment.mimeType || "Unknown type"}</span>
      </div>
      <div className="notebook-attachment-preview-body">
        {previewError ? (
          <div className="notebook-attachment-preview-fallback">
            <span>{previewError}</span>
            <span>Use download to open the original file if your browser cannot render it directly.</span>
          </div>
        ) : previewUrl && isPreviewableImageAttachment(attachment) ? (
          <img className="notebook-attachment-preview-image" src={previewUrl} alt={attachment.fileName} loading="lazy" />
        ) : previewUrl && isPdfAttachment(attachment) ? (
          <object className="notebook-attachment-preview-pdf" data={previewUrl} type="application/pdf">
            <div className="notebook-attachment-preview-fallback">
              <span>PDF preview unavailable in this browser.</span>
            </div>
          </object>
        ) : (
          <div className="notebook-attachment-preview-fallback">
            <span>Loading preview...</span>
          </div>
        )}
      </div>
    </div>
  );
}

function BenchlingSectionIndex(props: {
  sections: ReturnType<typeof extractNotebookDividerSections>;
  query: string;
  onQueryChange: (value: string) => void;
  onJump: (sectionId: string) => void;
}) {
  const { sections, query, onQueryChange, onJump } = props;
  return (
    <div>
      <label className="benchling-section-search">
        <Search size={13} />
        <input
          type="search"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder="Find a section"
        />
      </label>
      {sections.length === 0 ? (
        <div className="empty">No sections yet.</div>
      ) : (
        <div className="benchling-section-list">
          {sections.map((section) => (
            <button
              key={section.sectionId}
              type="button"
              className="benchling-section-link"
              onClick={() => onJump(section.sectionId)}
              title={section.label}
            >
              <span className="benchling-section-link-title">{section.title}</span>
              {section.meta ? <span className="benchling-section-link-meta">{section.meta}</span> : null}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

type NotebookPanelKey = "entryDetails" | "sections" | "linkedItems" | "activity" | "attachments";

const DEFAULT_OPEN_PANELS: Record<NotebookPanelKey, boolean> = {
  entryDetails: true,
  sections: false,
  linkedItems: false,
  activity: true,
  attachments: false
};

function NotebookSidePanel(props: {
  title: string;
  panelKey: NotebookPanelKey;
  openPanels: Record<NotebookPanelKey, boolean>;
  onToggle: (panelKey: NotebookPanelKey) => void;
  children: ReactNode;
}) {
  const { title, panelKey, openPanels, onToggle, children } = props;
  const isOpen = openPanels[panelKey];
  return (
    <section className={`notebook-panel${isOpen ? " open" : ""}`}>
      <button
        className="notebook-panel-summary"
        type="button"
        aria-expanded={isOpen}
        onClick={() => onToggle(panelKey)}
      >
        <span className="notebook-panel-summary-title">{title}</span>
        <ChevronDown size={14} className="notebook-panel-summary-icon" />
      </button>
      {isOpen ? <div className="notebook-panel-body">{children}</div> : null}
    </section>
  );
}

export default function NotebookView({
  notebook,
  entries,
  registry,
  notebookNavHint,
  defaultDividerVariant,
  onCreateRegistry,
  onCreateRegistryFromWidget,
  onOpenEntryImport,
  onCreateNewEntry
}: NotebookViewProps) {
  const notebookEditorBodyRef = useRef<HTMLDivElement | null>(null);
  const sectionHighlightTimerRef = useRef<number | null>(null);
  const attachmentPreviewTimerRef = useRef<number | null>(null);
  const [sectionQuery, setSectionQuery] = useState("");
  const [openPanels, setOpenPanels] = useState<Record<NotebookPanelKey, boolean>>(DEFAULT_OPEN_PANELS);
  const [hoveredAttachmentId, setHoveredAttachmentId] = useState<number | null>(null);
  const filteredNewEntryTargets = useMemo(() => {
    const normalizedQuery = notebook.newEntryLocationQuery.trim().toLowerCase();
    if (!normalizedQuery) return notebook.writableNotebookFolderTargets;
    return notebook.writableNotebookFolderTargets.filter((target) =>
      target.path.toLowerCase().includes(normalizedQuery) || target.name.toLowerCase().includes(normalizedQuery)
    );
  }, [notebook.newEntryLocationQuery, notebook.writableNotebookFolderTargets]);
  const dividerSections = useMemo(
    () => extractNotebookDividerSections(notebook.draft.contentHtml),
    [notebook.draft.contentHtml]
  );
  const filteredDividerSections = useMemo(() => {
    const normalizedQuery = sectionQuery.trim().toLowerCase();
    if (!normalizedQuery) return dividerSections;
    return dividerSections.filter((section) => section.searchText.includes(normalizedQuery));
  }, [dividerSections, sectionQuery]);
  const hoveredAttachment = useMemo(
    () => notebook.attachments.find((attachment) => attachment.id === hoveredAttachmentId) ?? null,
    [hoveredAttachmentId, notebook.attachments]
  );

  useEffect(() => {
    setSectionQuery("");
  }, [notebook.activeTabKey]);

  useEffect(() => {
    setOpenPanels(DEFAULT_OPEN_PANELS);
  }, [notebook.activeTabKey]);

  useEffect(() => {
    setHoveredAttachmentId(null);
    if (attachmentPreviewTimerRef.current != null) {
      window.clearTimeout(attachmentPreviewTimerRef.current);
      attachmentPreviewTimerRef.current = null;
    }
  }, [notebook.activeTabKey, notebook.attachments.length]);

  useEffect(() => {
    return () => {
      if (sectionHighlightTimerRef.current != null) {
        window.clearTimeout(sectionHighlightTimerRef.current);
      }
      if (attachmentPreviewTimerRef.current != null) {
        window.clearTimeout(attachmentPreviewTimerRef.current);
      }
    };
  }, []);

  const clearAttachmentPreview = () => {
    if (attachmentPreviewTimerRef.current != null) {
      window.clearTimeout(attachmentPreviewTimerRef.current);
      attachmentPreviewTimerRef.current = null;
    }
    setHoveredAttachmentId(null);
  };

  const scheduleAttachmentPreview = (attachmentId: number) => {
    if (attachmentPreviewTimerRef.current != null) {
      window.clearTimeout(attachmentPreviewTimerRef.current);
    }
    attachmentPreviewTimerRef.current = window.setTimeout(() => {
      attachmentPreviewTimerRef.current = null;
      setHoveredAttachmentId(attachmentId);
    }, 3000);
  };

  const jumpToDividerSection = (sectionId: string) => {
    const editorRoot = notebookEditorBodyRef.current;
    if (!editorRoot) return;
    const target = Array.from(editorRoot.querySelectorAll("[data-notebook-divider]")).find(
      (node) => (node as HTMLElement).dataset.sectionId === sectionId
    ) as HTMLElement | undefined;
    if (!target) return;
    target.scrollIntoView({ behavior: "smooth", block: "start" });
    target.classList.remove("jump-target");
    void target.offsetWidth;
    target.classList.add("jump-target");
    if (sectionHighlightTimerRef.current != null) {
      window.clearTimeout(sectionHighlightTimerRef.current);
    }
    sectionHighlightTimerRef.current = window.setTimeout(() => {
      target.classList.remove("jump-target");
      sectionHighlightTimerRef.current = null;
    }, 1800);
  };

  const togglePanel = (panelKey: NotebookPanelKey) => {
    setOpenPanels((current) => ({
      ...current,
      [panelKey]: !current[panelKey]
    }));
  };

  if (!notebook.notebookTabsHydrated) {
    return (
      <section className="workspace notebook-workspace content-page">
        <div className="notebook-editor-pane">
          <div className="notebook-editor-body">
            <div className="empty">Restoring your last open notebook entry...</div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      className={`workspace notebook-workspace content-page${notebook.notebookIsSplash ? " notebook-splash-mode" : ""}${
        notebook.notebookToolsCollapsed ? " notebook-tools-collapsed" : ""
      }`}
    >
      {!notebook.notebookIsSplash ? (
        <div
          ref={notebook.notebookTabsStripRef as RefObject<HTMLDivElement>}
          className="notebook-workspace-tabs relative flex items-center gap-0.5 px-1 pt-1"
        >
          {notebook.visibleNotebookTabs.map((tab) => {
            const isActive = tab.key === notebook.activeTabKey;
            const label = notebook.getNotebookTabLabel(tab);
            const tabTitle = tab.entryId == null ? `${label} (draft)` : label;
            return (
              <div
                key={tab.key}
                className="notebook-tab-item group"
                role="button"
                tabIndex={0}
                title={tabTitle}
                onClick={() => notebook.activateNotebookTab(tab.key)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") notebook.activateNotebookTab(tab.key);
                }}
              >
                <span className={`notebook-tab-label ${isActive ? "active" : ""}`}>
                  {label}
                </span>
                <button
                  className="notebook-tab-close"
                  type="button"
                  title="Close tab"
                  aria-label={`Close ${tabTitle}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    notebook.closeNotebookTab(tab.key);
                  }}
                >
                  <X size={12} />
                </button>
                <span
                  className={`notebook-tab-indicator ${isActive ? "active" : ""}`}
                />
              </div>
            );
          })}
          {notebook.overflowNotebookTabs.length > 0 ? (
            <div ref={notebook.overflowTabsMenuRef as RefObject<HTMLDivElement>} className="relative">
              <button
                className={`inline-flex h-[27px] min-w-[27px] flex-none items-center justify-center rounded-sm px-2 text-xs font-medium transition-colors duration-200 ${
                  notebook.overflowTabsOpen
                    ? "bg-[var(--ui-subtle)] text-[var(--ink)]"
                    : "text-[var(--muted)] hover:bg-[var(--ui-subtle)] hover:text-[var(--ink)]"
                }`}
                type="button"
                title="More tabs"
                aria-label={`Show ${notebook.overflowNotebookTabs.length} more tabs`}
                onClick={() => notebook.setOverflowTabsOpen((prev) => !prev)}
              >
                <span className="text-sm leading-none">...</span>
              </button>
              {notebook.overflowTabsOpen ? (
                <div className="absolute right-0 top-full z-30 mt-1 w-[260px] max-w-[70vw] rounded-md border border-[var(--panel-border-strong)] bg-[var(--panel)] p-1 shadow-[var(--shadow)]">
                  {notebook.overflowNotebookTabs.map((tab) => {
                    const isActive = tab.key === notebook.activeTabKey;
                    const label = notebook.getNotebookTabLabel(tab);
                    const tabTitle = tab.entryId == null ? `${label} (draft)` : label;
                    return (
                      <button
                        key={`overflow-${tab.key}`}
                        className={`block w-full truncate rounded px-2 py-1.5 text-left text-xs transition-colors ${
                          isActive
                            ? "bg-[var(--ui-subtle)] text-[var(--ink)]"
                            : "text-[var(--muted)] hover:bg-[var(--ui-subtle)] hover:text-[var(--ink)]"
                        }`}
                        type="button"
                        title={tabTitle}
                        onClick={() => {
                          notebook.activateNotebookTab(tab.key);
                          notebook.setOverflowTabsOpen(false);
                        }}
                      >
                        {label}
                      </button>
                    );
                  })}
                  {notebook.notebookTabs.length > 0 ? (
                    <>
                      <div className="my-1 border-t border-[var(--panel-border)]" />
                      <button
                        className="block w-full truncate rounded px-2 py-1.5 text-left text-xs text-[var(--danger)] transition-colors hover:bg-[var(--ui-subtle)]"
                        type="button"
                        onClick={notebook.closeAllNotebookTabs}
                      >
                        Close all tabs
                      </button>
                    </>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
          <button
            className="notebook-tab-new-btn"
            type="button"
            title="New tab"
            aria-label="Open new notebook tab"
            onClick={() => {
              notebook.setOverflowTabsOpen(false);
              onCreateNewEntry();
            }}
          >
            <span className="text-base leading-none">+</span>
          </button>
        </div>
      ) : null}
      <div className="notebook-editor-pane">
        {notebook.notebookIsSplash ? (
          <div className="notebook-splash">
            <div className="notebook-splash-icon" aria-hidden="true">
              <BookOpen size={20} />
            </div>
            <h2>Welcome to your notebook</h2>
            <p>Create a new entry, import files, or open an existing one from the {notebookNavHint}.</p>
            <div className="notebook-splash-actions">
              <button className="primary" type="button" onClick={onCreateNewEntry}>
                Create new entry
              </button>
              <button className="ghost" type="button" onClick={onOpenEntryImport}>
                Import files
              </button>
            </div>
            <p className="notebook-splash-meta">
              {entries.length === 0
                ? "No entries yet. Create your first notebook entry to get started."
                : `${entries.length} ${entries.length === 1 ? "entry is" : "entries are"} available.`}
            </p>
          </div>
        ) : (
          <div className="notebook-editor-body" ref={notebookEditorBodyRef}>
            <Editor
              title={notebook.draft.title}
              onTitleChange={notebook.setDraftTitle}
              contentHtml={notebook.draft.contentHtml}
              onUpdate={notebook.setDraftContentHtml}
              registerSnapshotProvider={notebook.registerEditorSnapshotProvider}
              onWidgetsChange={notebook.setDraftWidgets}
              registryItems={registry}
              defaultDividerVariant={defaultDividerVariant}
              onCreateRegistry={onCreateRegistry}
              onCreateRegistryFromWidget={onCreateRegistryFromWidget}
              onAddRegistryLink={(registryId, linkTypeValue, details) =>
                notebook.addRegistryLink(registryId, linkTypeValue, details ?? {})
              }
              onRegistryUsageChange={(registryId, aliquotsUsed) => notebook.upsertRegistryUsageLink(registryId, aliquotsUsed)}
              readOnly={notebook.editingDisabled}
              entries={entries}
              onImageAttachment={notebook.handleEntryAttachment}
            />
            {notebook.draft.tags.length > 0 ? (
              <BenchlingEntryTags tags={notebook.draft.tags} />
            ) : null}
          </div>
        )}
      </div>

      {!notebook.notebookIsSplash ? (
        <aside className={`notebook-tools-pane benchling-details-panel${notebook.notebookToolsCollapsed ? " is-collapsed" : ""}`}>
          {notebook.activeNotebookTab ? (
            <div className="notebook-panel-status">
              {notebook.activeEntry == null ? (
                <div className="benchling-status-badge status-draft">
                  <span className="benchling-status-dot" />
                  Draft
                </div>
              ) : notebook.activeEntry.isLocked ? (
                <div className="benchling-status-badge status-locked">
                  <span className="benchling-status-dot" />
                  Locked
                </div>
              ) : notebook.editingDisabled ? (
                <div className="benchling-status-badge status-locked">
                  <span className="benchling-status-dot" />
                  Read only
                </div>
              ) : (
                <div className="benchling-status-badge status-saved">
                  <span className="benchling-status-dot" />
                  Editable
                </div>
              )}
            </div>
          ) : null}
          <NotebookSidePanel
            title="Entry details"
            panelKey="entryDetails"
            openPanels={openPanels}
            onToggle={togglePanel}
          >
              {notebook.activeEntry ? (
                <>
                  <div className="benchling-rp-field">
                    <div className="benchling-rp-label">ID</div>
                    <div className="benchling-rp-value" style={{ fontFamily: "var(--font-mono, monospace)", fontSize: 11 }}>#{notebook.activeEntry.id}</div>
                  </div>
                  <div className="benchling-rp-field">
                    <div className="benchling-rp-label">Created</div>
                    <div className="benchling-rp-value">{new Date(notebook.activeEntry.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</div>
                  </div>
                  <div className="benchling-rp-field">
                    <div className="benchling-rp-label">Last modified</div>
                    <div className="benchling-rp-value">{new Date(notebook.activeEntry.updatedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</div>
                  </div>
                  <div className="benchling-rp-field">
                    <div className="benchling-rp-label">Folder</div>
                    <div className="benchling-rp-value">
                      <input
                        value={notebook.draft.project ?? ""}
                        onChange={(event) => notebook.setDraftProject(event.target.value)}
                        placeholder="Folder / collection"
                        disabled={notebook.editingDisabled}
                        style={{ width: "100%", fontSize: 12, padding: "4px 6px" }}
                      />
                    </div>
                  </div>
                  <div className="benchling-rp-field">
                    <div className="benchling-rp-label">Tags</div>
                    <div className="benchling-rp-value">
                      <input
                        value={notebook.draft.tags.join(", ")}
                        onChange={(event) => notebook.setDraftTagsFromInput(event.target.value)}
                        placeholder="cell culture, qc, pcr"
                        disabled={notebook.editingDisabled}
                        style={{ width: "100%", fontSize: 12, padding: "4px 6px" }}
                      />
                    </div>
                  </div>
                  <div className="benchling-rp-field">
                    <div className="benchling-rp-label">Created by</div>
                    <div className="benchling-rp-value">{notebook.activeEntry.createdByUserEmail ?? "Unknown"}</div>
                  </div>
                </>
              ) : null}
          </NotebookSidePanel>

          <NotebookSidePanel
            title="Sections"
            panelKey="sections"
            openPanels={openPanels}
            onToggle={togglePanel}
          >
              <BenchlingSectionIndex
                sections={filteredDividerSections}
                query={sectionQuery}
                onQueryChange={setSectionQuery}
                onJump={jumpToDividerSection}
              />
          </NotebookSidePanel>

          <NotebookSidePanel
            title="Linked items"
            panelKey="linkedItems"
            openPanels={openPanels}
            onToggle={togglePanel}
          >
              <BenchlingLinkedItems
                links={notebook.draft.registryLinks ?? []}
                registryItemById={notebook.registryItemById}
              />
          </NotebookSidePanel>

          <NotebookSidePanel
            title="Activity"
            panelKey="activity"
            openPanels={openPanels}
            onToggle={togglePanel}
          >
              {notebook.activeEntry ? (
                <BenchlingActivityFeed entry={notebook.activeEntry} versions={notebook.versions} />
              ) : (
                <div className="empty">No activity yet.</div>
              )}
          </NotebookSidePanel>

          <NotebookSidePanel
            title="Attachments"
            panelKey="attachments"
            openPanels={openPanels}
            onToggle={togglePanel}
          >
              <section className="attachments">
                <div className="versions-header">
                  <label
                    className={`ghost icon-button file-button${notebook.editingDisabled ? " disabled" : ""}`}
                    title="Upload attachment"
                  >
                    <Upload size={14} />
                    <input
                      type="file"
                      disabled={notebook.editingDisabled}
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        if (file) {
                          void notebook.handleEntryAttachment(file);
                        }
                        event.target.value = "";
                      }}
                    />
                  </label>
                </div>
                {notebook.attachments.length === 0 ? (
                  <div className="empty">No attachments yet.</div>
                ) : (
                  <div
                    className="attachment-list"
                    onMouseLeave={clearAttachmentPreview}
                    onBlurCapture={(event) => {
                      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                        clearAttachmentPreview();
                      }
                    }}
                  >
                    <NotebookAttachmentPreview attachment={hoveredAttachment} />
                    {notebook.attachments.map((file) => (
                      <div
                        key={file.id}
                        className={`attachment-row${hoveredAttachmentId === file.id ? " is-previewed" : ""}`}
                        onMouseEnter={() => scheduleAttachmentPreview(file.id)}
                        onFocusCapture={() => scheduleAttachmentPreview(file.id)}
                      >
                        <div>
                          <a
                            href={file.fileUrl}
                            onFocus={() => scheduleAttachmentPreview(file.id)}
                            onClick={(event) => {
                              event.preventDefault();
                              clearAttachmentPreview();
                              void notebook.handleDownloadEntryAttachment(file);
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
                            onClick={() => {
                              clearAttachmentPreview();
                              void notebook.handleDownloadEntryAttachment(file);
                            }}
                          >
                            <Download size={14} />
                          </button>
                          <button
                            className="ghost icon-button"
                            type="button"
                            title="Remove"
                            disabled={notebook.editingDisabled}
                            onClick={() => {
                              clearAttachmentPreview();
                              void notebook.handleDeleteEntryAttachment(file.id);
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
          </NotebookSidePanel>
        </aside>
      ) : null}

      {notebook.newEntryLocationPickerOpen ? (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              notebook.closeNewEntryLocationPicker();
            }
          }}
        >
          <div className="modal sidebar-folder-modal" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>Choose save location</h3>
                <p>You are at the BenchOS Lab root. Pick a folder to create the new notebook entry in.</p>
              </div>
              <button type="button" className="ghost small" onClick={notebook.closeNewEntryLocationPicker}>
                Close
              </button>
            </div>
            <div className="sidebar-folder-modal-body">
              <div className="sidebar-folder-modal-panel">
                <label className="sidebar-folder-modal-search">
                  <span>Save inside</span>
                  <input
                    type="search"
                    placeholder="Search your folders"
                    value={notebook.newEntryLocationQuery}
                    onChange={(event) => notebook.setNewEntryLocationQuery(event.target.value)}
                    autoFocus
                  />
                </label>
                <div className="sidebar-folder-target-list">
                  {filteredNewEntryTargets.length === 0 ? (
                    <div className="sidebar-control-empty">No writable notebook folders match your search.</div>
                  ) : (
                    filteredNewEntryTargets.map((target) => (
                      <button
                        key={`new-entry-target-${target.path}`}
                        type="button"
                        className={`sidebar-folder-target${
                          notebook.currentNotebookFolderPath === target.path ? " active" : ""
                        }`}
                        onClick={() => notebook.openNotebookDraftInFolder(target.path)}
                      >
                        <span className="sidebar-option-copy">
                          <span className="sidebar-option-title">{target.name}</span>
                          <span className="sidebar-option-meta">{target.path}</span>
                        </span>
                        {notebook.currentNotebookFolderPath === target.path ? <Check size={14} /> : <Folder size={14} />}
                      </button>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
