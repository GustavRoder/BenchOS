import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from "react";
import { Lock, PanelRight, RefreshCw, Unlock } from "lucide-react";
import {
  type SeqVizPayload,
  trackPageUsage,
  submitFeedback,
  uploadAgentFile,
  uploadEntryAttachment,
  uploadRegistryAttachment
} from "./api";
import { getSignedInFirstName } from "./utils/userDisplay";
import AppContentRouter from "./features/app-shell/AppContentRouter";
import AppGlobalOverlays from "./features/app-shell/AppGlobalOverlays";
import AppShellNavigation from "./features/app-shell/AppShellNavigation";
import AppTopbar, { type AppTopbarAction } from "./features/app-shell/AppTopbar";
import { getNewButtonTitle, getViewLabel } from "./features/app-shell/appShellLayout";
import { getNextGlobalChatboxMode } from "./features/chat/chatWorkspace";
import { normalizeHomeUpgradeLine } from "./features/home/homeChangelog";
import { buildGenBankFromSequence } from "./features/sequence/export";
import type { SequenceConstruct } from "./features/sequence/constructTypes";
import { getRegistryKindForSubstrate } from "./features/sequence/substrateTypes";
import { THEMES } from "./features/theme/themePreferences";
import { useAppActions } from "./hooks/useAppActions";
import { useAppData } from "./hooks/useAppData";
import { useAppShellPreferences } from "./hooks/useAppShellPreferences";
import useCalendarWorkspace from "./hooks/useCalendarWorkspace";
import { useChatWorkspace } from "./hooks/useChatWorkspace";
import { useNotebookWorkspace } from "./hooks/useNotebookWorkspace";
import { useSequenceWorkspace } from "./hooks/useSequenceWorkspace";
import { useAppShellLayout } from "./hooks/useAppShellLayout";
import { useCryoTrackerData } from "./hooks/useCryoTrackerData";
import { useShareModal } from "./hooks/useShareModal";
import { useStorageData } from "./hooks/useStorageData";
import { useTemplateWorkspace } from "./hooks/useTemplateWorkspace";
import { useTemplateVariableModal } from "./hooks/useTemplateVariableModal";
import { useThemePreferences } from "./hooks/useThemePreferences";
import { DASHBOARD_LINKS, type DashboardView } from "./components/DashboardNav";
import {
  createPageUsageSessionId,
  getTrackedActiveSeconds,
  isPageUsageSessionIdle,
  shouldTrackPageView
} from "./features/analytics/pageUsage";
import { Attachment, RegistryItem } from "./types";
import AuthPanel from "./components/AuthPanel";

const BENCHOS_VERSION = (import.meta.env.VITE_BENCHOS_VERSION as string | undefined) ?? "0.1.0";

type PageUsageSession = {
  page: DashboardView;
  sessionId: string;
  sessionStartedAt: string;
  segmentStartedAt: string;
  bufferedActiveSeconds: number;
  activeSinceMs: number | null;
  lastActivityAtMs: number | null;
};

export default function App() {
  const [status, setStatus] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [registryCreateOpen, setRegistryCreateOpen] = useState(false);
  const [contextSidebarCollapsed, setContextSidebarCollapsed] = useState(false);
  const [skillsRefreshTick, setSkillsRefreshTick] = useState(0);
  const [universeActiveRegistryId, setUniverseActiveRegistryId] = useState<number | null>(null);
  const [universeActiveProteinId, setUniverseActiveProteinId] = useState<string | null>(null);
  const [feedbackModalOpen, setFeedbackModalOpen] = useState(false);
  const [feedbackSubmitting, setFeedbackSubmitting] = useState(false);
  const [feedbackStatus, setFeedbackStatus] = useState<string | null>(null);
  const [feedbackDefaultCategory, setFeedbackDefaultCategory] = useState<string | null>(null);
  const [settingsPasswordModalTrigger, setSettingsPasswordModalTrigger] = useState(0);
  const pageUsageSessionRef = useRef<PageUsageSession | null>(null);
  const data = useAppData({ onStatusChange: setStatus });
  const {
    view,
    setView,
    sidebarCompact,
    setSidebarCompact,
    navPosition,
    setNavPosition,
    contextSidebarWidth,
    setContextSidebarWidth,
    dateFormat,
    setDateFormat,
    notebookDividerDefault,
    setNotebookDividerDefault,
    navOrder,
    handleUpdateNavOrder
  } = useAppShellPreferences(data.user?.id);
  const {
    currentTheme,
    customTheme,
    customDraft,
    setCustomDraft,
    customThemeModalOpen,
    closeCustomThemeModal,
    handleThemeSelection,
    handleApplyCustomTheme,
    handleResetCustomTheme
  } = useThemePreferences(data.user?.id);
  const [entryImportModalOpen, setEntryImportModalOpen] = useState(false);
  const [registryImportModalOpen, setRegistryImportModalOpen] = useState(false);
  const [sequenceOpenRequest, setSequenceOpenRequest] = useState<{ registryId: number; token: number } | null>(null);
  const [sequenceCreateRequestToken, setSequenceCreateRequestToken] = useState(0);
  const notebook = useNotebookWorkspace({
    user: data.user,
    activeView: view,
    entries: data.entries,
    setEntries: data.setEntries,
    entryFilters: data.entryFilters,
    registry: data.registry,
    linkableRegistry: data.linkableRegistry,
    notebookRootPath: data.notebookRootPath,
    notebookTemplatesRootPath: data.notebookTemplatesRootPath,
    notebookUnfiledFallback: data.notebookUnfiledFallback,
    onStatusChange: setStatus
  });
  const sequenceWorkspace = useSequenceWorkspace();
  const share = useShareModal({
    user: data.user,
    notebookUsers: notebook.notebookUsers,
    refreshNotebookUsers: notebook.refreshNotebookUsers
  });
  const templateWorkspace = useTemplateWorkspace({
    user: data.user,
    onStatusChange: setStatus
  });
  const calendar = useCalendarWorkspace({
    entries: data.entries,
    user: data.user,
    users: data.users,
    dateFormat,
    enabled: Boolean(data.user)
  });
  const syncChatEntryAttachments = useCallback((nextAttachments: Attachment[]) => {
    notebook.syncEntryAttachmentsFromExternal(nextAttachments);
  }, [notebook]);
  const syncChatRegistryItem = useCallback((item: RegistryItem) => {
    data.setRegistry((prev) => prev.map((entry) => (entry.id === item.id ? item : entry)));
    data.setUniverseRegistry((prev) => {
      const shouldAppearInUniverse = item.isPublic || item.createdByUserId === data.user?.id;
      if (!shouldAppearInUniverse) {
        return prev.filter((entry) => entry.id !== item.id);
      }
      const exists = prev.some((entry) => entry.id === item.id);
      const next = exists ? prev.map((entry) => (entry.id === item.id ? item : entry)) : [...prev, item];
      return [...next].sort((left, right) =>
        left.kind === right.kind ? left.name.localeCompare(right.name) : left.kind.localeCompare(right.kind)
      );
    });
  }, [data.setRegistry, data.setUniverseRegistry, data.user?.id]);
  const chat = useChatWorkspace({
    user: data.user,
    activeView: view,
    activeEntryId: notebook.activeId,
    uploadAgentFile,
    uploadEntryAttachment,
    uploadRegistryAttachment,
    onEntryAttachmentsSync: syncChatEntryAttachments,
    onRegistryItemSync: syncChatRegistryItem
  });
  const cryoTracker = useCryoTrackerData({
    user: data.user,
    activeView: view,
    onStatusChange: setStatus,
    onRegistryMutated: async () => {
      await Promise.all([
        data.refreshRegistry(),
        data.refreshUniverseRegistry(),
        data.refreshLinkableRegistry()
      ]);
    }
  });
  const storage = useStorageData({
    user: data.user,
    activeView: view,
    onStatusChange: setStatus,
    onRegistryMutated: async () => {
      await Promise.all([
        data.refreshRegistry(),
        data.refreshUniverseRegistry(),
        data.refreshLinkableRegistry()
      ]);
    }
  });
  const activeEntry = notebook.activeEntry;
  const actions = useAppActions({
    view,
    setView,
    setMobileNavOpen,
    setRegistryCreateOpen,
    setRegistryImportModalOpen,
    setUser: data.setUser,
    setAuthStatus: data.setAuthStatus,
    setSignupRequestCreateStatus: data.setSignupRequestCreateStatus,
    setSignupRequestsStatus: data.setSignupRequestsStatus,
    setApiKeyStatus: data.setApiKeyStatus,
    setPasswordResetTestStatus: data.setPasswordResetTestStatus,
    setLatestApiKey: data.setLatestApiKey,
    refreshRegistry: data.refreshRegistry,
    refreshUniverseRegistry: data.refreshUniverseRegistry,
    refreshLinkableRegistry: data.refreshLinkableRegistry,
    refreshUsers: data.refreshUsers,
    refreshSignupRequestsForAdmin: data.refreshSignupRequestsForAdmin,
    entries: data.entries,
    registry: data.registry,
    setRegistry: data.setRegistry,
    activeEntry,
    notebook,
    templateWorkspace,
    onCreateSequenceDraft: () => {
      setSequenceCreateRequestToken((current) => current + 1);
      setView("sequence");
      setMobileNavOpen(false);
    },
    onStatusChange: setStatus
  });
  const templateVariables = useTemplateVariableModal({
    activeEntry,
    draftContentHtml: notebook.draft.contentHtml,
    registry: data.registry,
    onDraftContentHtmlChange: notebook.setDraftContentHtml,
    onStatusChange: setStatus
  });
  const activeTemplate = templateWorkspace.activeTemplate;
  const editingDisabled = notebook.editingDisabled;
  const canDeleteActiveEntry = notebook.canDeleteActiveEntry;
  const notebookIsSplash = notebook.notebookIsSplash;
  const toggleWorkspaceChat = useCallback(() => {
    chat.handleGlobalChatboxModeChange(getNextGlobalChatboxMode(chat.globalChatboxMode));
    setMobileNavOpen(false);
  }, [chat.globalChatboxMode, chat.handleGlobalChatboxModeChange]);
  const activeContextSidebarCollapsible =
    view === "notebook" ||
    view === "calendar" ||
    view === "equipment-calendar" ||
    view === "universe" ||
    view === "cryo" ||
    view === "storage";

  const flushPageUsageSession = useCallback((options: { finalize?: boolean } = {}) => {
    const current = pageUsageSessionRef.current;
    if (!current || !data.user) return;

    const nowMs = Date.now();
    const segmentEndedAt = new Date(nowMs).toISOString();
    const activeSeconds = getTrackedActiveSeconds(current, nowMs);

    if (activeSeconds > 0 || options.finalize) {
      void trackPageUsage({
        page: current.page,
        sessionId: current.sessionId,
        sessionStartedAt: current.sessionStartedAt,
        segmentStartedAt: current.segmentStartedAt,
        segmentEndedAt,
        activeSeconds: Math.round(activeSeconds * 10) / 10
      }).catch(() => {
        // Ignore analytics delivery failures.
      });
    }

    if (options.finalize) {
      pageUsageSessionRef.current = null;
      return;
    }

    pageUsageSessionRef.current = {
      ...current,
      segmentStartedAt: segmentEndedAt,
      bufferedActiveSeconds: 0,
      activeSinceMs:
        document.visibilityState === "visible" && !isPageUsageSessionIdle(current, nowMs) ? nowMs : null,
      lastActivityAtMs: current.lastActivityAtMs
    };
  }, [data.user]);

  useEffect(() => {
    if (!data.user || !shouldTrackPageView(view)) {
      flushPageUsageSession({ finalize: true });
      return;
    }

    const now = Date.now();
    const current = pageUsageSessionRef.current;
    if (current?.page === view) {
      return;
    }
    if (current) {
      flushPageUsageSession({ finalize: true });
    }

    const startedAt = new Date(now).toISOString();
    pageUsageSessionRef.current = {
      page: view,
      sessionId: createPageUsageSessionId(),
      sessionStartedAt: startedAt,
      segmentStartedAt: startedAt,
      bufferedActiveSeconds: 0,
      activeSinceMs: document.visibilityState === "visible" ? now : null,
      lastActivityAtMs: document.visibilityState === "visible" ? now : null
    };
  }, [data.user, flushPageUsageSession, view]);

  useEffect(() => {
    if (!data.user) return;

    const markPageUsageActivity = () => {
      const current = pageUsageSessionRef.current;
      if (!current || document.visibilityState !== "visible") return;
      const now = Date.now();
      pageUsageSessionRef.current = {
        ...current,
        activeSinceMs: current.activeSinceMs ?? now,
        lastActivityAtMs: now
      };
    };

    const handleVisibilityChange = () => {
      const current = pageUsageSessionRef.current;
      if (!current) return;
      if (document.visibilityState === "hidden") {
        flushPageUsageSession();
        return;
      }
      const now = Date.now();
      pageUsageSessionRef.current = {
        ...current,
        segmentStartedAt: new Date(now).toISOString(),
        bufferedActiveSeconds: 0,
        activeSinceMs: now,
        lastActivityAtMs: now
      };
    };

    const handlePageHide = () => {
      flushPageUsageSession();
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      flushPageUsageSession();
    }, 60_000);

    window.addEventListener("pointerdown", markPageUsageActivity, { passive: true });
    window.addEventListener("keydown", markPageUsageActivity);
    window.addEventListener("wheel", markPageUsageActivity, { passive: true });
    window.addEventListener("touchstart", markPageUsageActivity, { passive: true });
    window.addEventListener("focus", markPageUsageActivity);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", handlePageHide);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("pointerdown", markPageUsageActivity);
      window.removeEventListener("keydown", markPageUsageActivity);
      window.removeEventListener("wheel", markPageUsageActivity);
      window.removeEventListener("touchstart", markPageUsageActivity);
      window.removeEventListener("focus", markPageUsageActivity);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", handlePageHide);
      flushPageUsageSession({ finalize: true });
    };
  }, [data.user, flushPageUsageSession]);

  const viewLabel = getViewLabel(view);
  const canCreateInView = view === "notebook" || view === "registry" || view === "templates" || view === "sequence";
  const newButtonTitle = getNewButtonTitle(view);
  const homeChangelogRecent = useMemo(() => data.homeChangelog.slice(0, 3), [data.homeChangelog]);
  const shellLayout = useAppShellLayout({
    view,
    navPosition,
    sidebarCompact,
    contextSidebarWidth,
    setContextSidebarWidth
  });
  const topbarExtraActions = useMemo<AppTopbarAction[]>(() => {
    const actions: AppTopbarAction[] = [];
    if (view === "sequence" && sequenceWorkspace.activeTab) {
      actions.push({
        key: "sequence-inspector",
        title: sequenceWorkspace.inspectorOpen ? "Hide details panel" : "Show details panel",
        icon: <PanelRight size={14} />,
        onClick: sequenceWorkspace.toggleInspectorOpen
      });
      actions.push({
        key: "sequence-lock",
        title: sequenceWorkspace.activeTab.isLocked ? "Unlock sequence" : "Lock sequence",
        icon: sequenceWorkspace.activeTab.isLocked ? <Unlock size={14} /> : <Lock size={14} />,
        onClick: sequenceWorkspace.toggleActiveLock
      });
    }
    if (view === "skills") {
      actions.push({
        key: "skills-refresh",
        title: "Refresh skills",
        icon: <RefreshCw size={14} />,
        onClick: () => setSkillsRefreshTick((prev) => prev + 1)
      });
    }
    return actions;
  }, [sequenceWorkspace.activeTab, sequenceWorkspace.inspectorOpen, sequenceWorkspace.toggleActiveLock, sequenceWorkspace.toggleInspectorOpen, view]);
  useEffect(() => {
    setMobileNavOpen(false);
  }, [view, notebook.activeId]);

  useEffect(() => {
    if (navPosition === "bottom") {
      setMobileNavOpen(false);
    }
  }, [navPosition]);

  if (!data.user) {
    return (
      <AuthPanel
        onLogin={actions.handleLogin}
        onForgotPassword={actions.handleForgotPassword}
        onRequestSignup={actions.handleRequestSignupFromLogin}
        status={data.authStatus}
      />
    );
  }

  const signedInFirstName = getSignedInFirstName(data.user);
  const isAdmin = data.user.role === "admin";
  const toolUserInitials = (() => {
    const parts = (data.user.name ?? "").trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return "XXX";
    return parts
      .slice(0, 4)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("")
      .slice(0, 4) || "XXX";
  })();
  const homeViewProps = {
    productName: data.clientProfile.branding.productName,
    signedInFirstName,
    homeShortcutCards: data.homeShortcutCards,
    homeChangelogRecent,
    homeChangelogRefreshLabel: data.homeChangelogRefreshLabel,
    onSelectView: setView,
    onOpenChat: (prompt: string) => {
      setView("chat");
      setMobileNavOpen(false);
      void chat.handleStartNewChatTask(prompt);
    },
    onLogout: actions.handleLogout,
    normalizeHomeUpgradeLine
  };
  const openSequenceWorkspaceForRegistry = (item: Pick<RegistryItem, "id" | "name" | "kind">) => {
    setSequenceOpenRequest({ registryId: item.id, token: Date.now() });
    setView("sequence");
    setMobileNavOpen(false);
  };
  const registryViewProps = {
    userId: data.user?.id ?? null,
    registry: data.registry,
    lookupItems: data.universeRegistry,
    registryTotal: data.registryTotal,
    registryKindCounts: data.registryKindCounts,
    registryPage: data.registryPage,
    registryPageSize: data.registryPageSize,
    registryQuery: data.registryQuery,
    registryKind: data.registryKind,
    isAdmin,
    registryMineOnly: data.registryMineOnly,
    registryHasAttachmentsOnly: data.registryHasAttachmentsOnly,
    registryCreateOpen,
    onRegistryQueryChange: (value: string) => {
      data.setRegistryQuery(value);
      data.setRegistryPage(0);
    },
    onRegistryKindChange: (value: string) => {
      data.setRegistryKind(value);
      data.setRegistryPage(0);
    },
    onRegistryMineOnlyChange: (value: boolean) => {
      data.setRegistryMineOnly(value);
      data.setRegistryPage(0);
    },
    onRegistryAttachmentsOnlyChange: (value: boolean) => {
      data.setRegistryHasAttachmentsOnly(value);
      data.setRegistryPage(0);
    },
    onRegistryPageChange: data.setRegistryPage,
    onRegistryCreate: actions.handleRegistryCreate,
    onRegistryUpdate: actions.handleRegistryUpdate,
    onRegistryDelete: actions.handleRegistryDelete,
    onRegistryAttachmentUpload: actions.handleRegistryAttachment,
    onRegistrySelectionChange: chat.setChatRegistrySelection,
    onOpenNotebookEntry: actions.handleOpenNotebookEntryFromRegistry,
    onOpenSequenceWorkspace: openSequenceWorkspaceForRegistry,
    onOpenRegistryCreate: () => setRegistryCreateOpen(true),
    onCloseRegistryCreate: () => setRegistryCreateOpen(false),
    onOpenChat: toggleWorkspaceChat
  };
  const sequenceViewProps = {
    registry: data.registry,
    workspace: sequenceWorkspace,
    openRegistryRequest: sequenceOpenRequest,
    createRequestToken: sequenceCreateRequestToken,
    onPromoteToRegistry: async ({
      title,
      sequence,
      annotations,
      substrateType,
      topology,
      moleculeType,
      constructs,
    }: {
      title: string;
      sequence: string;
      annotations: SeqVizPayload["annotations"];
      substrateType:
        | "plasmid"
        | "linear_dna"
        | "pcr_product"
        | "transcription_bubble"
        | "mismatch_bubble"
        | "replication_fork";
      topology: "linear" | "circular";
      moleculeType: "dsDNA" | "ssDNA" | "RNA" | "protein";
      constructs: SequenceConstruct[];
    }) => {
      const registryKind = getRegistryKindForSubstrate(substrateType);
      const created = await actions.handleRegistryCreate({
        name: title.trim() || "Untitled sequence",
        kind: registryKind,
        description: `Created from the BenchOS sequence workspace (${substrateType.replace(/_/g, " ")}).`,
        isPublic: false,
        metadata: {
          substrateType,
          sequenceTopology: topology,
          sequenceMoleculeType: moleculeType,
          sequenceConstructs: constructs,
        },
      });
      const genbank = buildGenBankFromSequence({
        name: title,
        sequence,
        annotations,
        substrateType,
        topology,
        moleculeType,
        constructs,
      });
      const file = new File([genbank], `${(title.trim() || "untitled-sequence").replace(/\s+/g, "-").toLowerCase()}.gb`, {
        type: "application/octet-stream",
      });
      await actions.handleRegistryAttachment(created.id, file);
      return { id: created.id, name: title.trim() || "Untitled sequence", kind: registryKind };
    },
    onSaveRegistryBacked: async ({
      registryId,
      title,
      sequence,
      annotations,
      substrateType,
      topology,
      moleculeType,
      constructs,
      sourceAttachmentId,
      existing,
    }: {
      registryId: number;
      title: string;
      sequence: string;
      annotations: SeqVizPayload["annotations"];
      substrateType:
        | "plasmid"
        | "linear_dna"
        | "pcr_product"
        | "transcription_bubble"
        | "mismatch_bubble"
        | "replication_fork";
      topology: "linear" | "circular";
      moleculeType: "dsDNA" | "ssDNA" | "RNA" | "protein";
      constructs: SequenceConstruct[];
      sourceAttachmentId?: number | null;
      existing: Pick<RegistryItem, "description" | "isPublic" | "metadata">;
    }) => {
      const registryKind = getRegistryKindForSubstrate(substrateType);
      const metadata = {
        ...(existing.metadata ?? {}),
        substrateType,
        sequenceTopology: topology,
        sequenceMoleculeType: moleculeType,
        sequenceConstructs: constructs,
      };
      await actions.handleRegistryUpdate(registryId, {
        name: title.trim() || "Untitled sequence",
        kind: registryKind,
        description: existing.description ?? `Updated from the BenchOS sequence workspace (${substrateType.replace(/_/g, " ")}).`,
        isPublic: existing.isPublic,
        metadata,
      });
      const genbank = buildGenBankFromSequence({
        name: title,
        sequence,
        annotations,
        substrateType,
        topology,
        moleculeType,
        constructs,
      });
      const file = new File([genbank], `${(title.trim() || "untitled-sequence").replace(/\s+/g, "-").toLowerCase()}.gb`, {
        type: "application/octet-stream",
      });
      const upload = await actions.handleRegistryAttachment(registryId, file, sourceAttachmentId ?? null);
      return {
        item: upload.registryItem,
        attachments: upload.attachments,
        sourceAttachmentId: upload.upload.id,
      };
    },
    onCreatePrimerRegistryItems: async (
      primers: Array<{
        name: string;
        sequence: string;
        tm: number;
        gcPercent: number;
        type: string;
        comment?: string;
      }>,
      options?: {
        sourceRegistryId?: number | null;
      }
    ) => {
      const relatedRegistryIds =
        options?.sourceRegistryId && Number.isInteger(options.sourceRegistryId) && options.sourceRegistryId > 0
          ? [options.sourceRegistryId]
          : undefined;
      const created = await Promise.all(
        primers.map((primer, index) =>
          actions.handleRegistryCreate({
            name: primer.name.trim() || `Sequence primer ${index + 1}`,
            kind: "Primers",
            description: "Created from the BenchOS sequence workspace.",
            isPublic: false,
            metadata: {
              primerType: primer.type,
              primerSequence: primer.sequence,
              primerLength: primer.sequence.length,
              primerTm: Number(primer.tm.toFixed(1)),
              primerGcContent: Number(primer.gcPercent.toFixed(2)),
              primerComment: primer.comment ?? "Designed in the BenchOS sequence workspace.",
              ...(relatedRegistryIds
                ? {
                    relatedRegistryIds,
                  }
                : {}),
            },
          })
        )
      );
      return created;
    },
    onOpenChat: toggleWorkspaceChat
  };
  const cryoTrackerViewProps = {
    cryoTracker
  };
  const storageViewProps = {
    storage,
    isAdmin
  };
  const templateWorkspaceViewProps = {
    templateWorkspace,
    registry: data.registry,
    entries: data.entries,
    onCreateRegistry: actions.handleRegistryCreate
  };
  const universeViewProps = {
    registryItems: data.universeRegistry,
    activeRegistryId: universeActiveRegistryId,
    activeProteinId: universeActiveProteinId,
    currentUserId: data.user.id,
    onActiveRegistryIdChange: setUniverseActiveRegistryId,
    onActiveProteinIdChange: setUniverseActiveProteinId,
    onOpenRegistry: () => {
      setView("registry");
      setMobileNavOpen(false);
    },
    onSaveRegistryMetadata: actions.handleUniverseMetadataSave
  };
  const toolsViewProps = {
    onOpenChat: toggleWorkspaceChat,
    onOpenToolSuggestionFeedback: () => {
      setFeedbackStatus(null);
      setFeedbackDefaultCategory("Feature request");
      setFeedbackModalOpen(true);
      setMobileNavOpen(false);
    },
    currentUserInitials: toolUserInitials,
    activeNotebookEntryTitle: notebook.activeEntry?.title ?? null,
    notebookEntries: data.entries,
    notebookFolders: notebook.notebookFolders
  };
  const openRegistryCreateFromUniverse = () => {
    setRegistryCreateOpen(true);
    setView("registry");
    setMobileNavOpen(false);
  };
  const chatViewProps = {
    chat,
    activeEntryId: activeEntry?.id ?? null,
    onOpenSkills: () => setView("skills")
  };
  const skillsViewProps = {
    active: true,
    isAdmin,
    refreshTick: skillsRefreshTick,
    onOpenChat: toggleWorkspaceChat
  };
  const settingsViewProps = {
    user: data.user,
    benchosVersion: BENCHOS_VERSION,
    marketingUrl: data.marketingSiteUrl,
    marketingLabel: data.marketingSiteLabel,
    currentTheme,
    customTheme,
    themes: THEMES,
    sidebarCompact,
    onThemeSelection: handleThemeSelection,
    onToggleSidebarCompact: () => setSidebarCompact((prev) => !prev),
    navOrder,
    navApps: DASHBOARD_LINKS
      .filter((link) => link.id !== "settings")
      .map((link) => ({ id: link.id, label: link.label })),
    onUpdateNavOrder: handleUpdateNavOrder,
    navPosition,
    onUpdateNavPosition: setNavPosition,
    notebookDividerDefault,
    onUpdateNotebookDividerDefault: setNotebookDividerDefault,
    onLogout: actions.handleLogout,
    canManageAdminTools: isAdmin,
    users: data.users,
    onCreateSignupRequest: actions.handleCreateSignupRequest,
    signupRequestCreateStatus: data.signupRequestCreateStatus,
    signupRequests: data.signupRequests,
    signupRequestsLoading: data.signupRequestsLoading,
    signupRequestsStatus: data.signupRequestsStatus,
    pageUsageSummary: data.pageUsageSummary,
    pageUsageLoading: data.pageUsageLoading,
    pageUsageStatus: data.pageUsageStatus,
    onRefreshPageUsageSummary: data.refreshPageUsageSummary,
    toolUsageSummary: data.toolUsageSummary,
    toolUsageLoading: data.toolUsageLoading,
    toolUsageStatus: data.toolUsageStatus,
    onRefreshToolUsageSummary: data.refreshToolUsageSummary,
    onApproveSignupRequest: actions.handleApproveSignupRequest,
    onDenySignupRequest: actions.handleDenySignupRequest,
    onCreateApiKey: actions.handleCreateApiKey,
    apiKeyStatus: data.apiKeyStatus,
    latestApiKey: data.latestApiKey,
    onSendPasswordResetTestEmail: actions.handleSendPasswordResetTestEmail,
    passwordResetTestStatus: data.passwordResetTestStatus,
    onChangePassword: actions.handleChangePassword,
    passwordModalTrigger: settingsPasswordModalTrigger,
    onUpdateUserRoles: actions.handleUpdateUserRoles,
    onDeleteUser: actions.handleDeleteUser,
    onOpenImportModal: () => setEntryImportModalOpen(true),
    onOpenRegistryImportModal: () => setRegistryImportModalOpen(true),
    onGenerateWeeklySummary: actions.handleGenerateWeeklySummary,
    onExportRegistryCsv: actions.handleExportRegistryCsv,
    onGenerateEntryHandoff: actions.handleGenerateEntryHandoff,
    auditLogs: data.auditLogs,
    entries: data.entries
  };
  const notebookViewProps = {
    notebook,
    entries: data.entries,
    registry: data.registry,
    notebookNavHint: shellLayout.notebookNavHint,
    defaultDividerVariant: notebookDividerDefault,
    onCreateRegistry: actions.handleRegistryCreate,
    onCreateRegistryFromWidget: actions.handleRegistryFromWidget,
    onOpenEntryImport: () => setEntryImportModalOpen(true),
    onCreateNewEntry: actions.handleNew
  };
  const calendarViewProps = {
    calendar
  };
  const entryImportModalProps = {
    open: entryImportModalOpen,
    onClose: () => setEntryImportModalOpen(false),
    onGoToNotebook: (entryId?: number) => {
      if (entryId != null) {
        void actions.handleOpenNotebookEntryFromRegistry(entryId);
        return;
      }
      setView("notebook");
      setMobileNavOpen(false);
    }
  };
  const registryImportModalProps = {
    open: registryImportModalOpen,
    onClose: () => setRegistryImportModalOpen(false),
    onImported: actions.handleRegistryImported
  };
  const customThemeModalProps = {
    open: customThemeModalOpen,
    customDraft,
    setCustomDraft,
    onClose: closeCustomThemeModal,
    onApply: handleApplyCustomTheme,
    onReset: handleResetCustomTheme
  };
  const openHelpView = () => {
    setView("help");
    setMobileNavOpen(false);
  };
  const openFeedbackModal = () => {
    setFeedbackStatus(null);
    setFeedbackDefaultCategory(null);
    setFeedbackModalOpen(true);
    setMobileNavOpen(false);
  };
  const openChangePassword = () => {
    setView("settings");
    setSettingsPasswordModalTrigger((current) => current + 1);
    setMobileNavOpen(false);
  };
  const helpViewProps = {
    user: data.user,
    onOpenChat: toggleWorkspaceChat
  };

  return (
    <div className={`app ${view === "notebook" ? "notebook-active" : ""} ${view === "chat" ? "chat-active" : ""}`}>
      <main
        className={`layout ${view === "home" ? "layout-home" : view === "notebook" ? "layout-notebook" : "layout-utility"} ${view === "chat" ? "layout-chat" : ""} nav-position-${navPosition} ${shellLayout.bottomContextLayoutClass}${activeContextSidebarCollapsible && contextSidebarCollapsed ? " context-sidebar-collapsed" : ""}`}
        style={shellLayout.layoutStyle}
      >
        {view !== "home" && navPosition !== "bottom" ? (
          <div className={`mobile-nav-scrim ${mobileNavOpen ? "open" : ""}`} onClick={() => setMobileNavOpen(false)} />
        ) : null}
        <AppShellNavigation
          activeView={view}
          navOrder={navOrder}
          navPosition={navPosition}
          mobileNavOpen={mobileNavOpen}
          sidebarCompact={sidebarCompact}
          layoutNavStyle={shellLayout.layoutNavStyle}
          isResizableContextNav={shellLayout.isResizableContextNav}
          showContextSidebarInNav={shellLayout.showContextSidebarInNav}
          showBottomContextSidebar={shellLayout.showBottomContextSidebar}
          notebook={notebook}
          calendar={calendar}
          cryoTracker={cryoTracker}
          storage={storage}
          isStorageAdmin={isAdmin}
          templateWorkspace={templateWorkspace}
          share={share}
          entries={data.entries}
          entryFilters={data.entryFilters}
          setEntryFilters={data.setEntryFilters}
          notebookRootPath={data.notebookRootPath}
          notebookTemplatesRootPath={data.notebookTemplatesRootPath}
          notebookTemplatesSharedRootPath={data.notebookTemplatesSharedRootPath}
          currentUser={data.user}
          signedInFirstName={signedInFirstName}
          onSelectView={setView}
          onUpdateNavOrder={handleUpdateNavOrder}
          onCloseMobileNav={() => setMobileNavOpen(false)}
          onLogout={actions.handleLogout}
          onOpenHelp={openHelpView}
          onOpenFeedback={openFeedbackModal}
          onOpenChangePassword={openChangePassword}
          onCreateNew={actions.handleNew}
          onOpenWorkspaceChat={toggleWorkspaceChat}
          universeRegistryItems={data.universeRegistry}
          universeActiveId={universeActiveProteinId}
          onUniverseSelect={(selection) => {
            setUniverseActiveProteinId(selection.id);
            setUniverseActiveRegistryId(selection.registryId);
          }}
          onOpenRegistry={() => {
            setView("registry");
            setMobileNavOpen(false);
          }}
          onOpenRegistryCreate={openRegistryCreateFromUniverse}
          contextSidebarCollapsed={contextSidebarCollapsed}
          onToggleContextSidebarCollapsed={() => setContextSidebarCollapsed((previous) => !previous)}
          onResizeContextNav={shellLayout.handleResizeContextNav}
          onResetContextNavWidth={shellLayout.handleResetContextNavWidth}
          onResizeBottomContextSidebar={shellLayout.handleResizeBottomContextSidebar}
          onResetBottomContextWidth={shellLayout.handleResetBottomContextWidth}
        />

        <div
          className={`content-rail${view !== "home" && view !== "notebook" ? " utility-content-rail" : ""}${
            view === "chat" ? " chat-content-rail" : ""
          }${view === "skills" ? " skills-content-rail" : ""}${view === "tools" ? " tools-content-rail" : ""}${
            view === "sequence" ? " sequence-content-rail" : ""
          }`}
        >
        {view !== "home" &&
        view !== "universe" &&
        view !== "registry" &&
        view !== "calendar" &&
        view !== "equipment-calendar" &&
        view !== "cryo" &&
        view !== "storage" &&
        view !== "tools" &&
        view !== "chat" &&
        view !== "skills" &&
        view !== "help" &&
        view !== "settings" ? (
          <AppTopbar
            activeView={view}
            viewLabel={viewLabel}
            status={status}
            canCreateInView={canCreateInView}
            newButtonTitle={newButtonTitle}
            notebook={notebook}
            activeEntry={activeEntry}
            editingDisabled={editingDisabled}
            canDeleteActiveEntry={canDeleteActiveEntry}
            notebookIsSplash={notebookIsSplash}
            activeTemplateCanShare={Boolean(activeTemplate?.canShare)}
            templateWorkspace={templateWorkspace}
            share={share}
            extraActions={topbarExtraActions}
            onCreateNew={actions.handleNew}
            onOpenNotebookPath={(path) => {
              setView("notebook");
              data.setEntryFilters({
                q: "",
                project: path,
                tag: "",
                from: "",
                to: ""
              });
              setMobileNavOpen(false);
            }}
          />
        ) : null}
          <AppContentRouter
            view={view}
          homeViewProps={homeViewProps}
          registryViewProps={registryViewProps}
          sequenceViewProps={sequenceViewProps}
          storageViewProps={storageViewProps}
            cryoTrackerViewProps={cryoTrackerViewProps}
            templateWorkspaceViewProps={templateWorkspaceViewProps}
            universeViewProps={universeViewProps}
            toolsViewProps={toolsViewProps}
            chatViewProps={chatViewProps}
            skillsViewProps={skillsViewProps}
            helpViewProps={helpViewProps}
            settingsViewProps={settingsViewProps}
            notebookViewProps={notebookViewProps}
            calendarViewProps={calendarViewProps}
          />
        </div>
      </main>
      <AppGlobalOverlays
        activeView={view}
        registry={data.registry}
        chat={chat}
        feedbackModalOpen={feedbackModalOpen}
        feedbackSubmitting={feedbackSubmitting}
        feedbackStatus={feedbackStatus}
        feedbackDefaultCategory={feedbackDefaultCategory}
        entryImportModalProps={entryImportModalProps}
        registryImportModalProps={registryImportModalProps}
        share={share}
        templateVariables={templateVariables}
        customThemeModalProps={customThemeModalProps}
        onCloseFeedbackModal={() => {
          if (feedbackSubmitting) return;
          setFeedbackStatus(null);
          setFeedbackDefaultCategory(null);
          setFeedbackModalOpen(false);
        }}
        onSubmitFeedback={async (payload) => {
          setFeedbackSubmitting(true);
          setFeedbackStatus(null);
          try {
            const result = await submitFeedback(payload);
            setFeedbackStatus(result.message ?? "Feedback sent.");
          } catch (error) {
            setFeedbackStatus(error instanceof Error ? error.message : "Unable to send feedback.");
          } finally {
            setFeedbackSubmitting(false);
          }
        }}
      />
    </div>
  );
}
