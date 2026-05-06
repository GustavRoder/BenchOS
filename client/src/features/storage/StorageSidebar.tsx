import { ChevronDown, Edit3, Plus, Search, Settings2, Snowflake, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

import type { StorageFreezer, StorageLayoutPreset } from "../../types";
import type { StorageController } from "../../hooks/useStorageData";
import WorkspaceSidebarChatAction from "../../components/WorkspaceSidebarChatAction";

type StorageSidebarProps = {
  storage: StorageController;
  isAdmin: boolean;
  compact?: boolean;
  onCloseMobileNav?: () => void;
  onOpenChat: () => void;
};

const LAYOUT_LABELS: Record<StorageLayoutPreset, string> = {
  mixed_5_6: "Rows 5 / 6 / 5 / 6",
  all_5: "All 5-drawer racks"
};

const BUTTON_STYLE = {
  height: 30,
  borderRadius: 6,
  border: "1px solid var(--border)",
  background: "var(--panel)",
  color: "var(--ink)",
  padding: "0 12px",
  fontSize: 12,
  display: "inline-flex",
  alignItems: "center",
  gap: 6
} satisfies CSSProperties;

const DANGER_BUTTON_STYLE = {
  ...BUTTON_STYLE,
  background: "var(--danger-bg)",
  color: "var(--danger-text)",
  border: "1px solid color-mix(in srgb, var(--danger-text) 18%, var(--border))"
} satisfies CSSProperties;

function Modal({
  title,
  open,
  onClose,
  children
}: {
  title: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal cryo-modal" onClick={(event) => event.stopPropagation()}>
        <div className="modal-header">
          <h3>{title}</h3>
          <button type="button" style={BUTTON_STYLE} onClick={onClose}>
            Close
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function StorageFreezerNode(props: {
  freezer: StorageFreezer;
  storage: StorageController;
  onCloseMobileNav?: () => void;
}) {
  const { freezer, storage, onCloseMobileNav } = props;
  const isActive = storage.selectedFreezerId === freezer.id;
  return (
    <button
      className={`entry-row cryo-sidebar-row ${isActive ? "active" : ""}`}
      type="button"
      onClick={() => {
        storage.handleSelectFreezer(freezer.id);
        onCloseMobileNav?.();
      }}
    >
      <span className="cryo-sidebar-icon">
        <Snowflake size={13} />
      </span>
      <span className="entry-title">{freezer.name}</span>
      <span className="template-row-meta">{storage.getFreezerItemCount(freezer.id)} items</span>
    </button>
  );
}

function StorageAdminControls({
  storage,
  compact
}: {
  storage: StorageController;
  compact: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [createName, setCreateName] = useState("");
  const [createNotes, setCreateNotes] = useState("");
  const [createLayoutPreset, setCreateLayoutPreset] = useState<StorageLayoutPreset>("mixed_5_6");
  const [freezerName, setFreezerName] = useState("");
  const [freezerNotes, setFreezerNotes] = useState("");
  const menuRef = useRef<HTMLDivElement | null>(null);
  const freezer = storage.selectedFreezer;

  useEffect(() => {
    setFreezerName(freezer?.name ?? "");
    setFreezerNotes(freezer?.notes ?? "");
  }, [freezer]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const handlePointerDown = (event: PointerEvent) => {
      if (menuRef.current?.contains(event.target as Node)) return;
      setMenuOpen(false);
    };
    window.addEventListener("pointerdown", handlePointerDown);
    return () => window.removeEventListener("pointerdown", handlePointerDown);
  }, [menuOpen]);

  return (
    <>
      <div className="storage-sidebar-admin" ref={menuRef}>
        <button
          className={`sidebar-toolbar-button${menuOpen ? " active" : ""}`}
          type="button"
          onClick={() => setMenuOpen((current) => !current)}
          aria-label="Open storage admin controls"
        >
          <Settings2 size={14} />
          {!compact ? <span className="sidebar-toolbar-label">Admin</span> : null}
          <ChevronDown size={14} />
        </button>
        {menuOpen ? (
          <div className="storage-sidebar-admin-panel sidebar-menu-surface">
            <button
              type="button"
              className="storage-sidebar-admin-item sidebar-menu-item"
              onClick={() => {
                setCreateName("");
                setCreateNotes("");
                setCreateLayoutPreset("mixed_5_6");
                setCreateOpen(true);
                setMenuOpen(false);
              }}
            >
              <span className="storage-sidebar-admin-item-text">
                <strong>Add freezer</strong>
                <span>Create a new freezer workspace.</span>
              </span>
              <Plus size={14} />
            </button>
            <button
              type="button"
              className="storage-sidebar-admin-item sidebar-menu-item"
              disabled={!freezer}
              onClick={() => {
                if (!freezer) return;
                setFreezerName(freezer.name);
                setFreezerNotes(freezer.notes ?? "");
                setEditOpen(true);
                setMenuOpen(false);
              }}
            >
              <span className="storage-sidebar-admin-item-text">
                <strong>Edit freezer</strong>
                <span>{freezer ? `Update ${freezer.name}.` : "Select a freezer first."}</span>
              </span>
              <Edit3 size={14} />
            </button>
          </div>
        ) : null}
      </div>

      <Modal title="Add freezer" open={createOpen} onClose={() => setCreateOpen(false)}>
        <div className="storage-form-grid">
          <label>
            <span>Name</span>
            <input value={createName} onChange={(event) => setCreateName(event.target.value)} placeholder="Freezer name" />
          </label>
          <label>
            <span>Layout</span>
            <select value={createLayoutPreset} onChange={(event) => setCreateLayoutPreset(event.target.value as StorageLayoutPreset)}>
              {Object.entries(LAYOUT_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Notes</span>
            <textarea rows={3} value={createNotes} onChange={(event) => setCreateNotes(event.target.value)} />
          </label>
          <div className="storage-inline-actions">
            <button
              type="button"
              style={BUTTON_STYLE}
              onClick={async () => {
                await storage.createFreezer({ name: createName, layoutPreset: createLayoutPreset, notes: createNotes });
                setCreateOpen(false);
              }}
            >
              Create freezer
            </button>
          </div>
        </div>
      </Modal>

      <Modal title={freezer ? `Edit ${freezer.name}` : "Edit freezer"} open={editOpen} onClose={() => setEditOpen(false)}>
        {freezer ? (
          <div className="storage-form-grid">
            <label>
              <span>Name</span>
              <input value={freezerName} onChange={(event) => setFreezerName(event.target.value)} />
            </label>
            <label>
              <span>Notes</span>
              <textarea rows={3} value={freezerNotes} onChange={(event) => setFreezerNotes(event.target.value)} />
            </label>
            <div className="storage-inline-actions">
              <button
                type="button"
                style={BUTTON_STYLE}
                onClick={async () => {
                  await storage.updateFreezer(freezer.id, { name: freezerName, notes: freezerNotes });
                  setEditOpen(false);
                }}
              >
                Save freezer
              </button>
              <button
                type="button"
                style={DANGER_BUTTON_STYLE}
                onClick={async () => {
                  if (!window.confirm(`Delete ${freezer.name}?`)) return;
                  await storage.deleteFreezer(freezer.id);
                  setEditOpen(false);
                }}
              >
                <Trash2 size={14} />
                Delete
              </button>
            </div>
          </div>
        ) : (
          <div className="empty">No freezer selected.</div>
        )}
      </Modal>
    </>
  );
}

export default function StorageSidebar({
  storage,
  isAdmin,
  compact = false,
  onCloseMobileNav,
  onOpenChat
}: StorageSidebarProps) {
  return (
    <aside className={`sidebar workspace-sidebar-shell ${compact ? "sidebar-compact" : ""}`}>
      <div className="sidebar-header minimal">
        <div className="sidebar-heading">
          <h2>Storage</h2>
          {!compact ? <p className="muted">Freezer ownership and drawer positions</p> : null}
        </div>
      </div>

      <div className="sidebar-toolbar">
        <label className="sidebar-search-input">
          <Search size={14} />
          <input
            type="search"
            placeholder={compact ? "Search..." : "Search freezers"}
            value={storage.searchValue}
            onChange={(event) => storage.setSearchValue(event.target.value)}
          />
        </label>
        {isAdmin ? (
          <div className="sidebar-toolbar-actions sidebar-toolbar-actions-single">
            <StorageAdminControls storage={storage} compact={compact} />
          </div>
        ) : null}
      </div>

      <div className="workspace-sidebar-content">
        <div className="sidebar-list tree">
          {storage.freezers.length === 0 ? (
            <div className="empty">No freezers yet.</div>
          ) : (
            <div className="sidebar-section">
              <div className="sidebar-section-header">
                <span>Freezers</span>
              </div>
              {storage.freezers.map((freezer) => (
                <StorageFreezerNode
                  key={freezer.id}
                  freezer={freezer}
                  storage={storage}
                  onCloseMobileNav={onCloseMobileNav}
                />
              ))}
            </div>
          )}
        </div>
      </div>
      <WorkspaceSidebarChatAction compact={compact} onOpen={onOpenChat} />
    </aside>
  );
}
