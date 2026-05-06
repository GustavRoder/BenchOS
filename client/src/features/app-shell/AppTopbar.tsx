import { Copy, Download, FilePlus2, Lock, Printer, Save, Share2, Trash2, Unlock, ChevronLeft, ChevronRight, CheckCircle } from "lucide-react";
import type { ReactNode } from "react";

import type { DashboardView } from "../../components/DashboardNav";
import type { NotebookWorkspaceController } from "../../hooks/useNotebookWorkspace";
import type { TemplateWorkspaceController } from "../../hooks/useTemplateWorkspace";
import type { ShareModalController } from "../../hooks/useShareModal";
import type { Entry } from "../../types";

export type AppTopbarAction = {
  key: string;
  title: string;
  icon: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
};

type AppTopbarProps = {
  activeView: DashboardView;
  viewLabel: string;
  status: string | null;
  canCreateInView: boolean;
  newButtonTitle: string;
  notebook: NotebookWorkspaceController;
  activeEntry: Entry | null;
  editingDisabled: boolean;
  canDeleteActiveEntry: boolean;
  notebookIsSplash: boolean;
  activeTemplateCanShare: boolean;
  templateWorkspace: TemplateWorkspaceController;
  share: ShareModalController;
  extraActions?: AppTopbarAction[];
  onCreateNew: () => void;
  onOpenNotebookPath?: (path: string) => void;
};

function Breadcrumbs({
  activeView,
  viewLabel,
  activeEntry,
  draftTitle,
  draftProject,
  onOpenNotebookPath
}: {
  activeView: DashboardView;
  viewLabel: string;
  activeEntry: Entry | null;
  draftTitle?: string;
  draftProject?: string | null;
  onOpenNotebookPath?: (path: string) => void;
}) {
  if (activeView === "sequence") {
    return null;
  }
  if (activeView === "notebook" && activeEntry) {
    const project = (draftProject || activeEntry.project || "").trim();
    const title = draftTitle || activeEntry.title || "Untitled";
    const projectSegments = project.split("/").map((segment) => segment.trim()).filter(Boolean);
    return (
      <div className="benchling-breadcrumbs">
        {projectSegments.map((segment, index) => {
          const path = projectSegments.slice(0, index + 1).join("/");
          const separator = index === projectSegments.length - 1 ? "\u203a" : "/";
          return (
            <div key={path} className="benchling-breadcrumb-group">
              <button
                className="benchling-breadcrumb-button"
                type="button"
                onClick={() => onOpenNotebookPath?.(path)}
                disabled={!onOpenNotebookPath}
                title={path}
              >
                {segment}
              </button>
              <span className="benchling-breadcrumb-sep">{separator}</span>
            </div>
          );
        })}
        <span className="benchling-breadcrumb-current">{title}</span>
      </div>
    );
  }
  if (activeView === "settings") {
    return null;
  }
  return (
    <div className="benchling-breadcrumbs">
      <span className="benchling-breadcrumb-current">{viewLabel}</span>
    </div>
  );
}

function StatusBadge({ entry, editingDisabled, isDraft }: { entry: Entry | null; editingDisabled: boolean; isDraft: boolean }) {
  if (isDraft) {
    return (
      <div className="benchling-status-badge status-draft">
        <span className="benchling-status-dot" />
        Draft
      </div>
    );
  }
  if (!entry) return null;
  if (entry.isLocked) {
    return (
      <div className="benchling-status-badge status-locked">
        <span className="benchling-status-dot" />
        Locked
      </div>
    );
  }
  if (editingDisabled) {
    return (
      <div className="benchling-status-badge status-locked">
        <span className="benchling-status-dot" />
        Read only
      </div>
    );
  }
  return (
    <div className="benchling-status-badge status-saved">
      <span className="benchling-status-dot" />
      Editable
    </div>
  );
}

export default function AppTopbar(props: AppTopbarProps) {
  const {
    activeView,
    viewLabel,
    status,
    canCreateInView,
    newButtonTitle,
    notebook,
    activeEntry,
    editingDisabled,
    canDeleteActiveEntry,
    notebookIsSplash,
    activeTemplateCanShare,
    templateWorkspace,
    share,
    extraActions = [],
    onCreateNew,
    onOpenNotebookPath,
  } = props;

  const moveUndoCount = notebook.moveUndoToast?.entryIds.length ?? 0;
  const moveUndoLabel =
    moveUndoCount > 0
      ? `Moved ${moveUndoCount} notebook ${moveUndoCount === 1 ? "entry" : "entries"} to ${notebook.undoMoveFolderLabel}.`
      : null;
  const notebookIconsOnly = activeView === "notebook" || activeView === "sequence";

  return (
    <header className={`topbar${activeView === "sequence" ? " sequence-topbar-offset" : ""}`}>
      <div className="topbar-left">
        <Breadcrumbs
          activeView={activeView}
          viewLabel={viewLabel}
          activeEntry={activeEntry}
          draftTitle={notebook.draft.title}
          draftProject={notebook.draft.project}
          onOpenNotebookPath={onOpenNotebookPath}
        />
      </div>
      <div className="topbar-spacer" style={{ flex: 1 }} />
      {activeView === "notebook" && notebook.activeNotebookTab ? (
        <StatusBadge
          entry={activeEntry}
          editingDisabled={editingDisabled}
          isDraft={Boolean(notebook.activeNotebookTab && !activeEntry)}
        />
      ) : null}
      <div className="topbar-actions">
        {moveUndoLabel ? (
          <div className="topbar-inline-notice" role="status" aria-live="polite">
            <span className="topbar-inline-notice-copy">{moveUndoLabel}</span>
            <div className="topbar-inline-notice-actions">
              <button
                className="ghost small"
                type="button"
                onClick={notebook.dismissMoveUndoToast}
                disabled={notebook.moveUndoBusy}
              >
                Dismiss
              </button>
              <button
                className="primary small"
                type="button"
                onClick={() => void notebook.handleUndoMoveEntries()}
                disabled={notebook.moveUndoBusy}
              >
                {notebook.moveUndoBusy ? "Undoing..." : "Undo"}
              </button>
            </div>
          </div>
        ) : null}
        {status ? <p className="status topbar-status">{status}</p> : null}
        {activeView === "sequence" ? <div id="sequence-topbar-slot" className="sequence-topbar-slot" /> : null}
        {extraActions.map((action) => (
          <button
            key={action.key}
            className={action.className ?? "ghost icon-button"}
            type="button"
            onClick={action.onClick}
            title={action.title}
            aria-label={action.title}
            disabled={action.disabled}
          >
            {action.icon}
          </button>
        ))}
        {canCreateInView ? (
          <button
            className={`ghost icon-button${notebookIconsOnly ? "" : " with-label"}`}
            onClick={onCreateNew}
            title={newButtonTitle}
            aria-label={newButtonTitle}
          >
            <FilePlus2 size={14} />
            {!notebookIconsOnly ? <span>New</span> : null}
          </button>
        ) : null}
        {activeView === "notebook" && activeEntry ? (
          <button
            className="ghost icon-button"
            onClick={() => void notebook.handleDuplicateEntry()}
            title="Duplicate entry"
            aria-label="Duplicate entry"
          >
            <Copy size={14} />
          </button>
        ) : null}
        {activeView === "notebook" && activeEntry ? (
          <button
            className="ghost icon-button"
            onClick={() => void notebook.handleExportEntryPdf()}
            title="Print entry"
            aria-label="Print entry"
          >
            <Printer size={14} />
          </button>
        ) : null}
        {activeView === "notebook" && activeEntry ? (
          <button
            className="ghost icon-button"
            onClick={() => void notebook.handleDownloadEntryPdf()}
            title="Download PDF"
            aria-label="Download PDF"
          >
            <Download size={14} />
          </button>
        ) : null}
        {activeView === "notebook" && activeEntry ? (
          <button
            className="ghost icon-button"
            onClick={() => void notebook.handleToggleLock()}
            disabled={activeEntry.canEdit === false}
            title={activeEntry.isLocked ? "Unlock entry" : "Lock entry"}
            aria-label={activeEntry.isLocked ? "Unlock entry" : "Lock entry"}
          >
            {activeEntry.isLocked ? <Unlock size={14} /> : <Lock size={14} />}
          </button>
        ) : null}
        {activeView === "notebook" && activeEntry ? (
          <button
            className="ghost icon-button"
            onClick={() => void share.openShareForEntry(activeEntry)}
            title="Share"
            aria-label="Share"
          >
            <Share2 size={14} />
          </button>
        ) : null}
        {activeView === "notebook" && activeEntry ? (
          <button
            className="ghost icon-button"
            onClick={() => void notebook.handleDeleteEntry()}
            disabled={editingDisabled || !canDeleteActiveEntry}
            title={canDeleteActiveEntry ? "Delete entry" : "Only the creator can delete this entry"}
            aria-label={canDeleteActiveEntry ? "Delete entry" : "Delete entry unavailable"}
          >
            <Trash2 size={14} />
          </button>
        ) : null}
        {activeView === "notebook" && !notebookIsSplash ? (
          <button
            className="ghost icon-button"
            type="button"
            onClick={() => notebook.setNotebookToolsOpen((prev) => !prev)}
            title={notebook.notebookToolsOpen ? "Hide side panel" : "Show side panel"}
            aria-label={notebook.notebookToolsOpen ? "Hide side panel" : "Show side panel"}
          >
            {notebook.notebookToolsOpen ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
          </button>
        ) : null}
        {activeView === "templates" && activeTemplateCanShare ? (
          <button className="ghost icon-button" onClick={() => void share.openShareForTemplate(templateWorkspace.activeTemplate!)} title="Share protocol">
            <Share2 size={14} />
          </button>
        ) : null}
        {activeView === "notebook" && !notebookIsSplash ? (
          <button
            className="primary icon-button"
            onClick={() => void notebook.handleSave()}
            disabled={editingDisabled}
            title="Save entry"
            aria-label="Save entry"
          >
            <Save size={14} />
            {!notebookIconsOnly ? <span>Save</span> : null}
          </button>
        ) : null}
        {activeView === "templates" ? (
          <button
            className="primary icon-button"
            onClick={() => void templateWorkspace.handleTemplateSave()}
            disabled={!templateWorkspace.canSaveTemplate}
            title="Save protocol"
          >
            <Save size={14} />
          </button>
        ) : null}
      </div>
    </header>
  );
}
