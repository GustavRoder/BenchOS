import { useEffect, useMemo, useRef, useState } from "react";
import { FolderOpen, Search } from "lucide-react";
import type { Template } from "../types";
import WorkspaceSidebarChatAction from "./WorkspaceSidebarChatAction";

type TemplateSidebarProps = {
  templates: Template[];
  activeId: number | null;
  onSelect: (template: Template) => void;
  onCreate: () => void;
  compact?: boolean;
  onOpenChat: () => void;
};

export default function TemplateSidebar({
  templates,
  activeId,
  onSelect,
  onCreate,
  compact = false,
  onOpenChat
}: TemplateSidebarProps) {
  const [searchValue, setSearchValue] = useState("");
  const [folderMenuOpen, setFolderMenuOpen] = useState(false);
  const [folderDraft, setFolderDraft] = useState("");
  const folderMenuRef = useRef<HTMLDivElement | null>(null);
  const [folders, setFolders] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem("labbook.templateFolders");
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string") : [];
    } catch {
      return [];
    }
  });
  const [openFolders, setOpenFolders] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem("labbook.openTemplateFolders");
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

  const normalizedSearch = searchValue.trim().toLowerCase();

  const filteredTemplates = useMemo(() => {
    if (!normalizedSearch) return templates;
    return templates.filter((template) => {
      const name = (template.name ?? "").toLowerCase();
      const folder = (template.project ?? "").toLowerCase();
      return name.includes(normalizedSearch) || folder.includes(normalizedSearch);
    });
  }, [templates, normalizedSearch]);

  const grouped = useMemo(() => {
    const map = new Map<string, Template[]>();
    filteredTemplates.forEach((template) => {
      const key = template.project?.trim() || "Unfiled";
      if (!map.has(key)) {
        map.set(key, []);
      }
      map.get(key)!.push(template);
    });
    folders.forEach((folder) => {
      const key = folder.trim();
      if (!key) return;
      if (!map.has(key)) {
        map.set(key, []);
      }
    });
    map.forEach((items) => {
      items.sort((a, b) => a.name.localeCompare(b.name));
    });
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [filteredTemplates, folders]);

  const toggleFolder = (name: string) => {
    setOpenFolders((prev) => ({ ...prev, [name]: !prev[name] }));
  };

  const handleCreateFolder = () => {
    const trimmed = folderDraft.trim();
    if (!trimmed) return;
    setFolders((prev) => {
      if (prev.some((item) => item.toLowerCase() === trimmed.toLowerCase())) return prev;
      return [...prev, trimmed];
    });
    setOpenFolders((prev) => ({ ...prev, [trimmed]: true }));
    setFolderDraft("");
    setFolderMenuOpen(false);
  };

  useEffect(() => {
    localStorage.setItem("labbook.templateFolders", JSON.stringify(folders));
  }, [folders]);

  useEffect(() => {
    localStorage.setItem("labbook.openTemplateFolders", JSON.stringify(openFolders));
  }, [openFolders]);

  useEffect(() => {
    if (!folderMenuOpen) return;
    const handler = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest(".folder-menu")) return;
      setFolderMenuOpen(false);
    };
    window.addEventListener("click", handler);
    return () => window.removeEventListener("click", handler);
  }, [folderMenuOpen]);

  return (
    <aside className={`sidebar workspace-sidebar-shell ${compact ? "sidebar-compact" : ""}`}>
      <div className="sidebar-header minimal">
        <div className="sidebar-heading">
          <h2>Templates</h2>
          {!compact ? <p className="muted">Folders and protocol templates</p> : null}
        </div>
        <div className="folder-menu workspace-sidebar-actions" ref={folderMenuRef}>
          <button className="folder-add" type="button" onClick={onCreate} title="New protocol">
            <span className="folder-add-text">+</span>
            <span className="folder-add-label">Protocol</span>
          </button>
          <button className="folder-add" type="button" onClick={() => setFolderMenuOpen((prev) => !prev)}>
            <span className="folder-add-label">New folder</span>
          </button>
          {folderMenuOpen ? (
            <div className="folder-menu-panel">
              <input
                value={folderDraft}
                onChange={(event) => setFolderDraft(event.target.value)}
                placeholder="New folder"
                autoFocus
              />
              <button className="primary" type="button" onClick={handleCreateFolder}>
                Create
              </button>
            </div>
          ) : null}
        </div>
      </div>

      <div className="sidebar-toolbar">
        <label className="sidebar-search-input">
          <Search size={14} />
          <input
            type="search"
            placeholder={compact ? "Search..." : "Search protocols"}
            value={searchValue}
            onChange={(event) => setSearchValue(event.target.value)}
          />
        </label>
      </div>

      <div className="workspace-sidebar-content">
        <div className="sidebar-list tree">
          {grouped.length === 0 ? (
            <div className="empty">No protocols yet.</div>
          ) : (
            <div className="sidebar-section">
              <div className="sidebar-section-header">
                <FolderOpen size={12} />
                <span>Folders</span>
              </div>
              {grouped.map(([folder, items]) => {
                const isOpen = openFolders[folder] ?? true;
                return (
                  <div key={folder} className="folder">
                    <button className="folder-toggle" type="button" onClick={() => toggleFolder(folder)}>
                      <span className="folder-caret">{isOpen ? "▾" : "▸"}</span>
                      <span className="folder-name">{folder}</span>
                      <span className="folder-count">{items.length}</span>
                    </button>
                    {isOpen ? (
                      <div className="folder-items">
                        {items.map((template) => (
                          <button
                            key={`${folder}-${template.id}`}
                            className={`entry-row ${activeId === template.id ? "active" : ""}`}
                            type="button"
                            onClick={() => onSelect(template)}
                          >
                            <span className="entry-title">{template.name?.trim() || `Untitled #${template.id}`}</span>
                            <span className="template-row-meta">
                              {template.canEdit === false ? "Read only" : "Editable"}
                              {template.sharedPermission ? " · Shared" : ""}
                            </span>
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
      <WorkspaceSidebarChatAction compact={compact} onOpen={onOpenChat} />
    </aside>
  );
}
