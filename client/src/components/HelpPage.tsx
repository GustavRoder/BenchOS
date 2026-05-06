import { useEffect, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";

import { useLocalWorkspaceSidebar } from "../hooks/useLocalWorkspaceSidebar";
import { useSidebarWidthCompact } from "../hooks/useSidebarWidthCompact";
import WorkspaceSidebarChatAction from "./WorkspaceSidebarChatAction";
import type { User } from "../types";
import { getHelpSectionsForUser } from "../features/help/helpContent";

type HelpPageProps = {
  user: User;
  onOpenChat: () => void;
};

export default function HelpPage({ user, onOpenChat }: HelpPageProps) {
  const sections = getHelpSectionsForUser(user);
  const [query, setQuery] = useState("");
  const [activeSectionId, setActiveSectionId] = useState(sections[0]?.id ?? "");
  const sidebarRef = useRef<HTMLElement | null>(null);
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});
  const {
    sidebarCollapsed,
    layoutStyle,
    resizerTitle,
    handleResizePointerDown,
    toggleSidebarCollapsed
  } = useLocalWorkspaceSidebar({
    storageKey: "labbook.helpSidebar",
    defaultWidth: 300,
    minWidth: 220,
    maxWidth: 420
  });
  const sidebarToolbarCompact = useSidebarWidthCompact(sidebarRef, 290);

  const normalizedQuery = query.trim().toLowerCase();
  const visibleSections = useMemo(() => {
    if (!normalizedQuery) return sections;
    return sections.filter((section) => {
      const haystack = [section.shortTitle, section.title, section.summary, ...section.bullets, ...section.tips]
        .join(" ")
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [normalizedQuery, sections]);

  useEffect(() => {
    if (visibleSections.some((section) => section.id === activeSectionId)) return;
    setActiveSectionId(visibleSections[0]?.id ?? "");
  }, [activeSectionId, visibleSections]);

  const scrollToSection = (sectionId: string) => {
    setActiveSectionId(sectionId);
    sectionRefs.current[sectionId]?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <section className="help-page content-page">
      <div
        className={`help-page-shell local-workspace-layout${sidebarCollapsed ? " sidebar-collapsed" : ""}`}
        style={layoutStyle}
      >
        <aside ref={sidebarRef} className="sidebar workspace-sidebar-shell help-sidebar-panel local-workspace-sidebar">
          <div className="sidebar-header minimal">
            <div className="sidebar-heading">
              <h2>Help Center</h2>
            </div>
          </div>

          <div className="sidebar-toolbar">
            <label className="sidebar-search-input help-sidebar-search-input">
              <Search size={14} />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search help"
              />
            </label>
          </div>

          <div className="workspace-sidebar-content">
            <div className="sidebar-list tree help-sidebar-section-list" aria-label="Help sections">
              {visibleSections.length === 0 ? <div className="empty">No documentation sections match this search.</div> : null}
              {visibleSections.map((section) => (
                <button
                  key={section.id}
                  type="button"
                  className={`entry-row help-sidebar-section-item${section.id === activeSectionId ? " active" : ""}`}
                  onClick={() => scrollToSection(section.id)}
                >
                  <span className="entry-title">{section.shortTitle}</span>
                </button>
              ))}
            </div>
          </div>

          <WorkspaceSidebarChatAction compact={sidebarToolbarCompact} onOpen={onOpenChat} />
        </aside>

        <button
          className="local-workspace-resizer"
          type="button"
          aria-label="Resize help sidebar"
          title={resizerTitle}
          onPointerDown={handleResizePointerDown}
          onDoubleClick={toggleSidebarCollapsed}
        />

        <div className="help-main-panel local-workspace-main">
          <div className="help-main-panel-body">
            <article className="help-document">
              <section className="help-document-hero">
                <p className="help-document-eyebrow">Documentation</p>
                <h1>How to use BenchOS</h1>
                <p className="help-document-intro">
                  BenchOS connects notebook records, registry assets, planning tools, tracking views, and assistant workflows. Use this guide as a practical reference for how the parts fit together and where to go for specific tasks.
                </p>
              </section>

              {visibleSections.length === 0 ? (
                <div className="help-document-empty">
                  <strong>No matching help sections</strong>
                  <p>Try a broader search term or clear the search field to return to the full guide.</p>
                </div>
              ) : null}

              {visibleSections.map((section) => (
                <section
                  key={section.id}
                  id={section.id}
                  ref={(node) => {
                    sectionRefs.current[section.id] = node;
                  }}
                  className="help-document-section"
                >
                  <div className="help-document-section-heading">
                    <h3>{section.title}</h3>
                  </div>
                  <p className="help-document-summary">{section.summary}</p>
                  <ul className="help-document-list">
                    {section.bullets.map((bullet) => (
                      <li key={`${section.id}-${bullet}`}>{bullet}</li>
                    ))}
                  </ul>
                  <div className="help-document-tips">
                    <strong>Tips and tricks</strong>
                    <ul className="help-document-list help-document-tip-list">
                      {section.tips.map((tip) => (
                        <li key={`${section.id}-tip-${tip}`}>{tip}</li>
                      ))}
                    </ul>
                  </div>
                </section>
              ))}
            </article>
          </div>
        </div>
      </div>
    </section>
  );
}
