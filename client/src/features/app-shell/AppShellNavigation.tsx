import type { CSSProperties, Dispatch, PointerEvent as ReactPointerEvent, SetStateAction } from "react";

import DashboardNav, { type DashboardView } from "../../components/DashboardNav";
import CalendarSidebar from "../../components/CalendarSidebar";
import EquipmentBookingSidebar from "../../components/EquipmentBookingSidebar";
import Sidebar from "../../components/Sidebar";
import TemplateSidebar from "../../components/TemplateSidebar";
import UniverseSidebar, { type UniverseSidebarSelection } from "../../components/UniverseSidebar";
import WorkspaceSidebarChatAction from "../../components/WorkspaceSidebarChatAction";
import CryoTrackerSidebar from "../cryo/CryoTrackerSidebar";
import StorageSidebar from "../storage/StorageSidebar";
import type { NavPosition } from "./appShellPreferences";
import type { NotebookWorkspaceController } from "../../hooks/useNotebookWorkspace";
import type { CryoTrackerController } from "../../hooks/useCryoTrackerData";
import type { StorageController } from "../../hooks/useStorageData";
import type { TemplateWorkspaceController } from "../../hooks/useTemplateWorkspace";
import type { ShareModalController } from "../../hooks/useShareModal";
import type { CalendarWorkspaceController } from "../../hooks/useCalendarWorkspace";
import type { Entry, RegistryItem, User } from "../../types";
import type { EntryFilters } from "../../api";

type AppShellNavigationProps = {
  activeView: DashboardView;
  navOrder: DashboardView[];
  navPosition: NavPosition;
  mobileNavOpen: boolean;
  sidebarCompact: boolean;
  layoutNavStyle: CSSProperties | undefined;
  isResizableContextNav: boolean;
  showContextSidebarInNav: boolean;
  showBottomContextSidebar: boolean;
  notebook: NotebookWorkspaceController;
  calendar: CalendarWorkspaceController;
  cryoTracker: CryoTrackerController;
  storage: StorageController;
  isStorageAdmin: boolean;
  templateWorkspace: TemplateWorkspaceController;
  share: ShareModalController;
  entries: Entry[];
  entryFilters: EntryFilters;
  setEntryFilters: Dispatch<SetStateAction<EntryFilters>>;
  notebookRootPath: string;
  notebookTemplatesRootPath: string;
  notebookTemplatesSharedRootPath: string;
  currentUser: User;
  signedInFirstName: string;
  onSelectView: (view: DashboardView) => void;
  onUpdateNavOrder: (nextOrder: DashboardView[]) => void;
  onCloseMobileNav: () => void;
  onLogout: () => void;
  onOpenHelp: () => void;
  onOpenFeedback: () => void;
  onOpenChangePassword: () => void;
  onCreateNew: () => void;
  onOpenWorkspaceChat: () => void;
  onResizeContextNav: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onResetContextNavWidth: () => void;
  universeRegistryItems: RegistryItem[];
  universeActiveId: string | null;
  onUniverseSelect: (selection: UniverseSidebarSelection) => void;
  onOpenRegistry: () => void;
  onOpenRegistryCreate: () => void;
  contextSidebarCollapsed: boolean;
  onToggleContextSidebarCollapsed: () => void;
  onResizeBottomContextSidebar: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onResetBottomContextWidth: () => void;
};

const COLLAPSIBLE_CONTEXT_SIDEBAR_VIEWS = new Set<DashboardView>([
  "notebook",
  "calendar",
  "equipment-calendar",
  "universe",
  "cryo",
  "storage"
]);

function NotebookContextSidebar(props: {
  notebook: NotebookWorkspaceController;
  share: ShareModalController;
  entries: Entry[];
  entryFilters: EntryFilters;
  setEntryFilters: Dispatch<SetStateAction<EntryFilters>>;
  notebookRootPath: string;
  notebookTemplatesRootPath: string;
  notebookTemplatesSharedRootPath: string;
  currentUser: User;
  sidebarCompact: boolean;
  onCloseMobileNav?: () => void;
  onOpenWorkspaceChat: () => void;
}) {
  const {
    notebook,
    share,
    entries,
    entryFilters,
    setEntryFilters,
    notebookRootPath,
    notebookTemplatesRootPath,
    notebookTemplatesSharedRootPath,
    currentUser,
    sidebarCompact,
    onCloseMobileNav,
    onOpenWorkspaceChat
  } = props;

  return (
    <Sidebar
      entries={entries}
      users={notebook.notebookUsers}
      folders={notebook.notebookFolders}
      notebookRootPath={notebookRootPath}
      notebookTemplatesRootPath={notebookTemplatesRootPath}
      notebookTemplatesSharedRootPath={notebookTemplatesSharedRootPath}
      currentUser={currentUser}
      activeId={notebook.activeId}
      onSelect={(entry) => {
        notebook.handleSelect(entry);
        onCloseMobileNav?.();
      }}
      onCreateFolder={notebook.handleCreateNotebookFolder}
      onUpdateFolder={notebook.handleUpdateNotebookFolder}
      onDeleteFolder={notebook.handleDeleteNotebookFolder}
      onMoveEntries={notebook.handleMoveEntriesToFolder}
      onShareEntry={(entry) => {
        void share.openShareForEntry(entry);
      }}
      onDeleteEntries={async (entryIds) => {
        await notebook.handleDeleteEntries(entryIds);
      }}
      filters={{
        q: entryFilters.q ?? "",
        project: entryFilters.project ?? "",
        tag: entryFilters.tag ?? "",
        from: entryFilters.from ?? "",
        to: entryFilters.to ?? ""
      }}
      onFilterChange={setEntryFilters}
      focusedFolderPath={notebook.currentNotebookFolderPath}
      onFocusedFolderPathChange={notebook.setCurrentNotebookFolderPath}
      compact={sidebarCompact}
      footer={<WorkspaceSidebarChatAction compact={sidebarCompact} onOpen={onOpenWorkspaceChat} />}
    />
  );
}

export default function AppShellNavigation(props: AppShellNavigationProps) {
  const {
    activeView,
    navOrder,
    navPosition,
    mobileNavOpen,
    sidebarCompact,
    layoutNavStyle,
    isResizableContextNav,
    showContextSidebarInNav,
    showBottomContextSidebar,
    notebook,
    calendar,
    cryoTracker,
    storage,
    isStorageAdmin,
    templateWorkspace,
    share,
    entries,
    entryFilters,
    setEntryFilters,
    notebookRootPath,
    notebookTemplatesRootPath,
    notebookTemplatesSharedRootPath,
    currentUser,
    signedInFirstName,
    onSelectView,
    onUpdateNavOrder,
    onCloseMobileNav,
    onLogout,
    onOpenHelp,
    onOpenFeedback,
    onOpenChangePassword,
    onCreateNew,
    onOpenWorkspaceChat,
    universeRegistryItems,
    universeActiveId,
    onUniverseSelect,
    onOpenRegistry,
    onOpenRegistryCreate,
    contextSidebarCollapsed,
    onToggleContextSidebarCollapsed,
    onResizeContextNav,
    onResetContextNavWidth,
    onResizeBottomContextSidebar,
    onResetBottomContextWidth
  } = props;
  const collapsibleContextSidebarActive = COLLAPSIBLE_CONTEXT_SIDEBAR_VIEWS.has(activeView);
  const contextSidebarIsCollapsed = collapsibleContextSidebarActive && contextSidebarCollapsed;
  const workspaceSidebarResizerTitle = contextSidebarIsCollapsed
    ? "Double-click to expand sidebar"
    : collapsibleContextSidebarActive
      ? "Drag to resize sidebar. Double-click to collapse."
      : "Drag to resize sidebar. Double-click to reset.";

  return (
    <>
      {activeView !== "home" ? (
        <aside
          className={[
            "layout-nav",
            showContextSidebarInNav ? "with-sidebar" : "rail-only",
            `nav-position-${navPosition}`,
            sidebarCompact ? "compact" : "expanded",
            contextSidebarIsCollapsed ? "context-sidebar-collapsed" : "",
            mobileNavOpen ? "open" : ""
          ].join(" ")}
          style={layoutNavStyle}
        >
        <DashboardNav
          activeView={activeView}
          onSelect={(nextView) => {
            onSelectView(nextView);
            onCloseMobileNav();
          }}
          navOrder={navOrder}
          onUpdateNavOrder={onUpdateNavOrder}
          onLogout={onLogout}
          signedInFirstName={signedInFirstName}
          currentUserName={currentUser.name}
          currentUserEmail={currentUser.email}
          onOpenHelp={onOpenHelp}
          onOpenFeedback={onOpenFeedback}
          onOpenChangePassword={onOpenChangePassword}
        />
          {isResizableContextNav ? (
            <button
              className={`layout-nav-resizer${collapsibleContextSidebarActive ? " workspace-sidebar-resizer" : ""}`}
              type="button"
              aria-label="Resize navigation sidebar"
              title={workspaceSidebarResizerTitle}
              onPointerDown={(event) => {
                if (contextSidebarIsCollapsed) return;
                onResizeContextNav(event);
              }}
              onDoubleClick={() => {
                if (collapsibleContextSidebarActive) {
                  onToggleContextSidebarCollapsed();
                  return;
                }
                onResetContextNavWidth();
              }}
            />
          ) : null}
          {showContextSidebarInNav && activeView === "notebook" ? (
            <NotebookContextSidebar
              notebook={notebook}
              share={share}
              entries={entries}
              entryFilters={entryFilters}
              setEntryFilters={setEntryFilters}
              notebookRootPath={notebookRootPath}
              notebookTemplatesRootPath={notebookTemplatesRootPath}
              notebookTemplatesSharedRootPath={notebookTemplatesSharedRootPath}
              currentUser={currentUser}
              sidebarCompact={sidebarCompact}
              onCloseMobileNav={onCloseMobileNav}
              onOpenWorkspaceChat={onOpenWorkspaceChat}
            />
          ) : null}
          {showContextSidebarInNav && activeView === "calendar" ? (
            <CalendarSidebar
              calendar={calendar}
              compact={sidebarCompact}
              onCloseMobileNav={onCloseMobileNav}
              onOpenChat={onOpenWorkspaceChat}
            />
          ) : null}
          {showContextSidebarInNav && activeView === "equipment-calendar" ? (
            <EquipmentBookingSidebar
              compact={sidebarCompact}
              currentUserId={currentUser.id}
              isAdmin={currentUser.role === "admin"}
              onCloseMobileNav={onCloseMobileNav}
              onOpenChat={onOpenWorkspaceChat}
            />
          ) : null}
          {showContextSidebarInNav && activeView === "templates" ? (
            <TemplateSidebar
              templates={templateWorkspace.templates}
              activeId={templateWorkspace.activeTemplateId}
              onSelect={(template) => {
                templateWorkspace.handleSelectTemplate(template);
                onCloseMobileNav();
              }}
              onCreate={onCreateNew}
              compact={sidebarCompact}
              onOpenChat={onOpenWorkspaceChat}
            />
          ) : null}
          {showContextSidebarInNav && activeView === "cryo" ? (
            <CryoTrackerSidebar
              cryoTracker={cryoTracker}
              compact={sidebarCompact}
              onCloseMobileNav={onCloseMobileNav}
              onOpenChat={onOpenWorkspaceChat}
            />
          ) : null}
          {showContextSidebarInNav && activeView === "storage" ? (
            <StorageSidebar
              storage={storage}
              isAdmin={isStorageAdmin}
              compact={sidebarCompact}
              onCloseMobileNav={onCloseMobileNav}
              onOpenChat={onOpenWorkspaceChat}
            />
          ) : null}
          {showContextSidebarInNav && activeView === "universe" ? (
            <UniverseSidebar
              registryItems={universeRegistryItems}
              activeId={universeActiveId}
              onSelect={(item) => {
                onUniverseSelect(item);
                onCloseMobileNav();
              }}
              onOpenRegistryCreate={onOpenRegistryCreate}
              onOpenRegistry={onOpenRegistry}
              currentUserId={currentUser.id}
              isAdmin={currentUser.role === "admin"}
              compact={sidebarCompact}
              onOpenChat={onOpenWorkspaceChat}
            />
          ) : null}
        </aside>
      ) : null}

      {showBottomContextSidebar && activeView === "notebook" ? (
        <aside className={`bottom-context-rail${contextSidebarIsCollapsed ? " context-sidebar-collapsed" : ""}`}>
          <NotebookContextSidebar
            notebook={notebook}
            share={share}
            entries={entries}
            entryFilters={entryFilters}
            setEntryFilters={setEntryFilters}
            notebookRootPath={notebookRootPath}
            notebookTemplatesRootPath={notebookTemplatesRootPath}
            notebookTemplatesSharedRootPath={notebookTemplatesSharedRootPath}
            currentUser={currentUser}
            sidebarCompact={sidebarCompact}
            onOpenWorkspaceChat={onOpenWorkspaceChat}
          />
        </aside>
      ) : null}
      {showBottomContextSidebar && activeView === "calendar" ? (
        <aside className={`bottom-context-rail${contextSidebarIsCollapsed ? " context-sidebar-collapsed" : ""}`}>
          <CalendarSidebar
            calendar={calendar}
            compact={sidebarCompact}
            onOpenChat={onOpenWorkspaceChat}
          />
        </aside>
      ) : null}
      {showBottomContextSidebar && activeView === "equipment-calendar" ? (
        <aside className={`bottom-context-rail${contextSidebarIsCollapsed ? " context-sidebar-collapsed" : ""}`}>
          <EquipmentBookingSidebar
            compact={sidebarCompact}
            currentUserId={currentUser.id}
            isAdmin={currentUser.role === "admin"}
            onOpenChat={onOpenWorkspaceChat}
          />
        </aside>
      ) : null}
      {showBottomContextSidebar && activeView === "templates" ? (
        <aside className={`bottom-context-rail${contextSidebarIsCollapsed ? " context-sidebar-collapsed" : ""}`}>
          <TemplateSidebar
            templates={templateWorkspace.templates}
            activeId={templateWorkspace.activeTemplateId}
            onSelect={templateWorkspace.handleSelectTemplate}
            onCreate={onCreateNew}
            compact={sidebarCompact}
            onOpenChat={onOpenWorkspaceChat}
          />
        </aside>
      ) : null}
      {showBottomContextSidebar && activeView === "cryo" ? (
        <aside className={`bottom-context-rail${contextSidebarIsCollapsed ? " context-sidebar-collapsed" : ""}`}>
          <CryoTrackerSidebar
            cryoTracker={cryoTracker}
            compact={sidebarCompact}
            onOpenChat={onOpenWorkspaceChat}
          />
        </aside>
      ) : null}
      {showBottomContextSidebar && activeView === "storage" ? (
        <aside className={`bottom-context-rail${contextSidebarIsCollapsed ? " context-sidebar-collapsed" : ""}`}>
          <StorageSidebar
            storage={storage}
            isAdmin={isStorageAdmin}
            compact={sidebarCompact}
            onOpenChat={onOpenWorkspaceChat}
          />
        </aside>
      ) : null}
      {showBottomContextSidebar && activeView === "universe" ? (
        <aside className={`bottom-context-rail${contextSidebarIsCollapsed ? " context-sidebar-collapsed" : ""}`}>
          <UniverseSidebar
            registryItems={universeRegistryItems}
            activeId={universeActiveId}
            onSelect={onUniverseSelect}
            onOpenRegistryCreate={onOpenRegistryCreate}
            onOpenRegistry={onOpenRegistry}
            currentUserId={currentUser.id}
            isAdmin={currentUser.role === "admin"}
            compact={sidebarCompact}
            onOpenChat={onOpenWorkspaceChat}
          />
        </aside>
      ) : null}
      {showBottomContextSidebar ? (
        <button
          className={`bottom-context-resizer${collapsibleContextSidebarActive ? " workspace-sidebar-resizer" : ""}${contextSidebarIsCollapsed ? " context-sidebar-collapsed" : ""}`}
          type="button"
          aria-label="Resize workspace sidebar"
          title={workspaceSidebarResizerTitle}
          onPointerDown={(event) => {
            if (contextSidebarIsCollapsed) return;
            onResizeBottomContextSidebar(event);
          }}
          onDoubleClick={() => {
            if (collapsibleContextSidebarActive) {
              onToggleContextSidebarCollapsed();
              return;
            }
            onResetBottomContextWidth();
          }}
        />
      ) : null}
    </>
  );
}
