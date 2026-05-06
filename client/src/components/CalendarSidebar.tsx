import type { ReactNode } from "react";
import { CalendarDays, ChevronDown, History, Plus, Search } from "lucide-react";
import { useState } from "react";

import type { CalendarWorkspaceController } from "../hooks/useCalendarWorkspace";
import { formatExperimentDateRange } from "../hooks/useCalendarWorkspace";
import WorkspaceSidebarChatAction from "./WorkspaceSidebarChatAction";

type CalendarSidebarProps = {
  calendar: CalendarWorkspaceController;
  compact?: boolean;
  onCloseMobileNav?: () => void;
  onOpenChat: () => void;
};

export default function CalendarSidebar({
  calendar,
  compact = false,
  onCloseMobileNav,
  onOpenChat
}: CalendarSidebarProps) {
  const [sectionsOpen, setSectionsOpen] = useState({
    current: true,
    upcoming: true,
    past: false
  });

  const toggleSection = (key: keyof typeof sectionsOpen) => {
    setSectionsOpen((current) => ({
      ...current,
      [key]: !current[key]
    }));
  };

  const renderSection = (
    key: keyof typeof sectionsOpen,
    label: string,
    items: typeof calendar.filteredExperiments,
    emptyLabel: string,
    icon: ReactNode
  ) => (
    <div className="sidebar-section">
      <button
        className="sidebar-section-header sidebar-section-toggle"
        type="button"
        onClick={() => toggleSection(key)}
        aria-expanded={sectionsOpen[key]}
      >
        {icon}
        <span>{label}</span>
        <span className="template-row-meta">{items.length}</span>
        <span className="sidebar-section-caret" aria-hidden="true">
          <ChevronDown
            size={12}
            style={{ transform: sectionsOpen[key] ? "rotate(0deg)" : "rotate(-90deg)", transition: "transform 120ms ease" }}
          />
        </span>
      </button>
      {sectionsOpen[key] ? (
        <div className="sidebar-section-list">
          {items.length === 0 ? (
            <div className="calendar-sidebar-empty">{emptyLabel}</div>
          ) : (
            items.map((experiment) => (
              <button
                key={experiment.id}
                className={`entry-row ${calendar.selectedExperimentId === experiment.id ? "active" : ""}`}
                type="button"
                onClick={() => {
                  calendar.loadExperimentIntoForm(experiment, { openForm: true });
                  onCloseMobileNav?.();
                }}
              >
                <span className="entry-title">{experiment.title || "Untitled"}</span>
                <span className="template-row-meta">{formatExperimentDateRange(experiment, calendar.dateFormat)}</span>
              </button>
            ))
          )}
        </div>
      ) : null}
    </div>
  );

  return (
    <aside className={`sidebar workspace-sidebar-shell ${compact ? "sidebar-compact" : ""}`}>
      <div className="sidebar-header minimal">
        <div className="sidebar-heading">
          <h2>Calendar</h2>
        </div>
      </div>

      <div className="sidebar-toolbar calendar-sidebar-toolbar">
        <label className="sidebar-search-input">
          <Search size={14} />
          <input
            type="search"
            placeholder={compact ? "Search..." : "Search events"}
            value={calendar.searchValue}
            onChange={(event) => calendar.setSearchValue(event.target.value)}
          />
        </label>
        <button
          className="sidebar-toolbar-button"
          type="button"
          onClick={() => {
            calendar.openCreateForm();
            onCloseMobileNav?.();
          }}
        >
          <Plus size={14} />
          <span className="sidebar-toolbar-label">New event</span>
        </button>
      </div>

      <div className="workspace-sidebar-content">
        <div className="sidebar-list tree">
          {renderSection("current", "Current", calendar.currentExperiments, "No current events.", <CalendarDays size={12} />)}
          {renderSection("upcoming", "Upcoming", calendar.upcomingExperiments, "No future events.", <CalendarDays size={12} />)}
          {renderSection("past", "Past", calendar.pastExperiments, "No past events.", <History size={12} />)}
        </div>
      </div>
      <WorkspaceSidebarChatAction compact={compact} onOpen={onOpenChat} />
    </aside>
  );
}
