import { useCallback, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";

import {
  fetchAuditLogs,
  fetchEntries,
  fetchHomeUpgrades,
  fetchMe,
  fetchPageUsageSummary,
  fetchToolUsageSummary,
  fetchProfile,
  fetchRegistry,
  fetchSignupRequests,
  fetchUsers,
  type EntryFilters,
  type HomeUpgrade
} from "../api";
import {
  DEFAULT_CLIENT_PROFILE,
  buildHomeShortcutCards,
  getMarketingSiteLabel,
  getMarketingSiteUrl,
  getNotebookTemplatesRoot,
  getNotebookTemplatesSharedRoot,
  getNotebookUnfiledFallback,
  type ClientProfile
} from "../profile";
import { formatHomeChangelogRefreshLabel, msUntilNextLocalHour, normalizeHomeUpgradeItems } from "../features/home/homeChangelog";
import type { AuditLog, Entry, PageUsageSummary, RegistryItem, SignupRequest, ToolUsageSummary, User } from "../types";

export type AppDataController = {
  clientProfile: ClientProfile;
  homeShortcutCards: ReturnType<typeof buildHomeShortcutCards>;
  notebookRootPath: string;
  notebookTemplatesRootPath: string;
  notebookTemplatesSharedRootPath: string;
  notebookUnfiledFallback: string;
  marketingSiteUrl: string | null;
  marketingSiteLabel: string | null;
  entries: Entry[];
  setEntries: Dispatch<SetStateAction<Entry[]>>;
  registry: RegistryItem[];
  setRegistry: Dispatch<SetStateAction<RegistryItem[]>>;
  universeRegistry: RegistryItem[];
  setUniverseRegistry: Dispatch<SetStateAction<RegistryItem[]>>;
  registryTotal: number;
  registryKindCounts: Record<string, number>;
  registryQuery: string;
  setRegistryQuery: Dispatch<SetStateAction<string>>;
  registryKind: string;
  setRegistryKind: Dispatch<SetStateAction<string>>;
  registryMineOnly: boolean;
  setRegistryMineOnly: Dispatch<SetStateAction<boolean>>;
  registryHasAttachmentsOnly: boolean;
  setRegistryHasAttachmentsOnly: Dispatch<SetStateAction<boolean>>;
  registryPage: number;
  setRegistryPage: Dispatch<SetStateAction<number>>;
  registryPageSize: number;
  entryFilters: EntryFilters;
  setEntryFilters: Dispatch<SetStateAction<EntryFilters>>;
  auditLogs: AuditLog[];
  homeChangelog: HomeUpgrade[];
  homeChangelogRefreshLabel: string;
  linkableRegistry: RegistryItem[];
  users: User[];
  user: User | null;
  setUser: Dispatch<SetStateAction<User | null>>;
  authStatus: string | null;
  setAuthStatus: Dispatch<SetStateAction<string | null>>;
  signupRequestCreateStatus: string | null;
  setSignupRequestCreateStatus: Dispatch<SetStateAction<string | null>>;
  signupRequests: SignupRequest[];
  signupRequestsLoading: boolean;
  signupRequestsStatus: string | null;
  pageUsageSummary: PageUsageSummary | null;
  pageUsageLoading: boolean;
  pageUsageStatus: string | null;
  toolUsageSummary: ToolUsageSummary | null;
  toolUsageLoading: boolean;
  toolUsageStatus: string | null;
  setSignupRequestsStatus: Dispatch<SetStateAction<string | null>>;
  apiKeyStatus: string | null;
  setApiKeyStatus: Dispatch<SetStateAction<string | null>>;
  passwordResetTestStatus: string | null;
  setPasswordResetTestStatus: Dispatch<SetStateAction<string | null>>;
  latestApiKey: string | null;
  setLatestApiKey: Dispatch<SetStateAction<string | null>>;
  refreshRegistry: () => Promise<void>;
  refreshUniverseRegistry: () => Promise<RegistryItem[]>;
  refreshLinkableRegistry: () => Promise<RegistryItem[]>;
  refreshSignupRequestsForAdmin: () => Promise<void>;
  refreshPageUsageSummary: (days?: number) => Promise<PageUsageSummary | null>;
  refreshToolUsageSummary: (days?: number) => Promise<ToolUsageSummary | null>;
  refreshUsers: () => Promise<void>;
};

type UseAppDataOptions = {
  onStatusChange: (status: string | null) => void;
};

export function useAppData({ onStatusChange }: UseAppDataOptions): AppDataController {
  const [clientProfile, setClientProfile] = useState<ClientProfile>(DEFAULT_CLIENT_PROFILE);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [registry, setRegistry] = useState<RegistryItem[]>([]);
  const [universeRegistry, setUniverseRegistry] = useState<RegistryItem[]>([]);
  const [registryTotal, setRegistryTotal] = useState(0);
  const [registryKindCounts, setRegistryKindCounts] = useState<Record<string, number>>({});
  const [registryQuery, setRegistryQuery] = useState("");
  const [registryKind, setRegistryKind] = useState<string>("All");
  const [registryMineOnly, setRegistryMineOnly] = useState(true);
  const [registryHasAttachmentsOnly, setRegistryHasAttachmentsOnly] = useState(false);
  const [registryPage, setRegistryPage] = useState(0);
  const registryPageSize = 50;
  const [entryFilters, setEntryFilters] = useState<EntryFilters>({
    q: "",
    project: "",
    tag: "",
    from: "",
    to: ""
  });
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [homeChangelog, setHomeChangelog] = useState<HomeUpgrade[]>(DEFAULT_CLIENT_PROFILE.ui.homeChangelog);
  const [homeChangelogUsesDefault, setHomeChangelogUsesDefault] = useState(true);
  const [homeChangelogRefreshedAt, setHomeChangelogRefreshedAt] = useState<string | null>(null);
  const [linkableRegistry, setLinkableRegistry] = useState<RegistryItem[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [user, setUser] = useState<User | null>(null);
  const [authStatus, setAuthStatus] = useState<string | null>(null);
  const [signupRequestCreateStatus, setSignupRequestCreateStatus] = useState<string | null>(null);
  const [signupRequests, setSignupRequests] = useState<SignupRequest[]>([]);
  const [signupRequestsLoading, setSignupRequestsLoading] = useState(false);
  const [signupRequestsStatus, setSignupRequestsStatus] = useState<string | null>(null);
  const [pageUsageSummary, setPageUsageSummary] = useState<PageUsageSummary | null>(null);
  const [pageUsageLoading, setPageUsageLoading] = useState(false);
  const [pageUsageStatus, setPageUsageStatus] = useState<string | null>(null);
  const [toolUsageSummary, setToolUsageSummary] = useState<ToolUsageSummary | null>(null);
  const [toolUsageLoading, setToolUsageLoading] = useState(false);
  const [toolUsageStatus, setToolUsageStatus] = useState<string | null>(null);
  const [apiKeyStatus, setApiKeyStatus] = useState<string | null>(null);
  const [passwordResetTestStatus, setPasswordResetTestStatus] = useState<string | null>(null);
  const [latestApiKey, setLatestApiKey] = useState<string | null>(null);

  const defaultHomeChangelog = useMemo(
    () => normalizeHomeUpgradeItems(clientProfile.ui.homeChangelog),
    [clientProfile.ui.homeChangelog]
  );
  const homeShortcutCards = useMemo(() => buildHomeShortcutCards(clientProfile), [clientProfile]);
  const notebookRootPath = clientProfile.notebook.rootFolderName;
  const notebookTemplatesRootPath = getNotebookTemplatesRoot(clientProfile);
  const notebookTemplatesSharedRootPath = getNotebookTemplatesSharedRoot(clientProfile);
  const notebookUnfiledFallback = getNotebookUnfiledFallback(clientProfile);
  const marketingSiteUrl = getMarketingSiteUrl(clientProfile);
  const marketingSiteLabel = getMarketingSiteLabel(clientProfile);
  const homeChangelogRefreshLabel = useMemo(
    () => formatHomeChangelogRefreshLabel(homeChangelogRefreshedAt),
    [homeChangelogRefreshedAt]
  );

  useEffect(() => {
    let isActive = true;
    fetchProfile()
      .then((profile) => {
        if (!isActive) return;
        setClientProfile(profile);
      })
      .catch(() => {
        if (!isActive) return;
        setClientProfile(DEFAULT_CLIENT_PROFILE);
      });
    return () => {
      isActive = false;
    };
  }, []);

  useEffect(() => {
    if (!homeChangelogUsesDefault) return;
    setHomeChangelog(defaultHomeChangelog);
  }, [defaultHomeChangelog, homeChangelogUsesDefault]);

  useEffect(() => {
    fetchMe()
      .then((result) => {
        setUser(result.user);
      })
      .catch(() => setUser(null));
  }, []);

  useEffect(() => {
    setRegistryMineOnly(true);
    setRegistryPage(0);
  }, [user?.id]);

  const buildRegistryFetchFilters = useCallback(
    () => ({
      q: registryQuery,
      kind: registryKind === "All" ? "" : registryKind,
      limit: registryPageSize,
      offset: registryPage * registryPageSize,
      hasAttachments: registryHasAttachmentsOnly,
      includeEntryLinks: true,
      ownerOnly: registryMineOnly
    }),
    [registryHasAttachmentsOnly, registryKind, registryMineOnly, registryPage, registryQuery]
  );

  const fetchRegistryPages = useCallback(async (options: {
    ownerOnly?: boolean;
    publicOnly?: boolean;
    includePublic?: boolean;
  } = {}) => {
    if (!user) return [] as RegistryItem[];
    const batchSize = 200;
    let offset = 0;
    const collected: RegistryItem[] = [];
    while (offset < 10_000) {
      const pageResult = await fetchRegistry({
        ownerOnly: options.ownerOnly,
        includePublic: options.includePublic,
        limit: batchSize,
        offset
      });
      const visibleItems = options.publicOnly
        ? pageResult.items.filter((item) => item.isPublic)
        : pageResult.items;
      collected.push(...visibleItems);
      if (pageResult.items.length < batchSize || offset + pageResult.items.length >= pageResult.total) {
        break;
      }
      offset += batchSize;
    }
    return Array.from(new Map(collected.map((item) => [item.id, item])).values()).sort((left, right) =>
      left.kind === right.kind ? left.name.localeCompare(right.name) : left.kind.localeCompare(right.kind)
    );
  }, [user]);

  const refreshLinkableRegistry = useCallback(async () => {
    if (!user) {
      setLinkableRegistry([]);
      return [] as RegistryItem[];
    }
    const deduped = await fetchRegistryPages({ ownerOnly: true });
    setLinkableRegistry(deduped);
    return deduped;
  }, [fetchRegistryPages, user]);

  const refreshUniverseRegistry = useCallback(async () => {
    if (!user) {
      setUniverseRegistry([]);
      return [] as RegistryItem[];
    }
    const items =
      user.role === "admin"
        ? await fetchRegistryPages()
        : Array.from(
            new Map(
              (
                await Promise.all([
                  fetchRegistryPages({ ownerOnly: true }),
                  fetchRegistryPages({ includePublic: true, publicOnly: true })
                ])
              )
                .flat()
                .map((item) => [item.id, item])
            ).values()
          ).sort((left, right) =>
            left.kind === right.kind ? left.name.localeCompare(right.name) : left.kind.localeCompare(right.kind)
          );
    setUniverseRegistry(items);
    return items;
  }, [fetchRegistryPages, user]);

  const refreshRegistry = useCallback(async () => {
    if (!user) return;
    const registryData = await fetchRegistry(buildRegistryFetchFilters());
    setRegistry(registryData.items);
    setRegistryTotal(registryData.total);
    if (registryData.kindCounts) setRegistryKindCounts(registryData.kindCounts);
  }, [buildRegistryFetchFilters, user]);

  const refreshSignupRequestsForAdmin = useCallback(async () => {
    if (!user || user.role !== "admin") return;
    const requests = await fetchSignupRequests();
    setSignupRequests(requests);
  }, [user]);

  const refreshPageUsageSummary = useCallback(async (days = 30) => {
    if (!user || user.role !== "admin") {
      setPageUsageSummary(null);
      setPageUsageStatus(null);
      return null;
    }
    setPageUsageLoading(true);
    setPageUsageStatus(null);
    try {
      const result = await fetchPageUsageSummary(days);
      setPageUsageSummary(result.summary);
      return result.summary;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to load page usage analytics.";
      setPageUsageStatus(message);
      return null;
    } finally {
      setPageUsageLoading(false);
    }
  }, [user]);

  const refreshToolUsageSummary = useCallback(async (days = 30) => {
    if (!user || user.role !== "admin") {
      setToolUsageSummary(null);
      setToolUsageStatus(null);
      return null;
    }
    setToolUsageLoading(true);
    setToolUsageStatus(null);
    try {
      const result = await fetchToolUsageSummary(days);
      setToolUsageSummary(result.summary);
      return result.summary;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to load tool usage analytics.";
      setToolUsageStatus(message);
      return null;
    } finally {
      setToolUsageLoading(false);
    }
  }, [user]);

  const refreshUsers = useCallback(async () => {
    if (!user) {
      setUsers([]);
      return;
    }
    const nextUsers = await fetchUsers();
    setUsers(nextUsers);
  }, [user]);

  useEffect(() => {
    if (!user) return;
    refreshRegistry().catch(() => onStatusChange("Unable to load data. Is the server running?"));
  }, [onStatusChange, refreshRegistry, user]);

  useEffect(() => {
    if (!user) {
      setRegistry([]);
      setRegistryTotal(0);
      setRegistryKindCounts({});
      return;
    }
    const refreshAll = () => {
      void refreshRegistry().catch(() => {
        // Keep the last successful registry snapshot if background refresh fails.
      });
      void refreshLinkableRegistry().catch(() => {
        // Keep the last successful linkable registry snapshot if background refresh fails.
      });
      void refreshUniverseRegistry().catch(() => {
        // Keep the last successful universe snapshot if background refresh fails.
      });
    };
    const interval = window.setInterval(refreshAll, 60_000);
    window.addEventListener("focus", refreshAll);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refreshAll);
    };
  }, [refreshLinkableRegistry, refreshRegistry, refreshUniverseRegistry, user]);

  useEffect(() => {
    if (!user) {
      setLinkableRegistry([]);
      return;
    }
    refreshLinkableRegistry().catch(() => onStatusChange("Unable to load your registry link options."));
  }, [onStatusChange, refreshLinkableRegistry, user]);

  useEffect(() => {
    if (!user) {
      setUniverseRegistry([]);
      return;
    }
    refreshUniverseRegistry().catch(() => onStatusChange("Unable to load universe proteins."));
  }, [onStatusChange, refreshUniverseRegistry, user]);

  useEffect(() => {
    if (!user) return;
    fetchEntries(entryFilters)
      .then(setEntries)
      .catch(() => onStatusChange("Unable to load data. Is the server running?"));
  }, [entryFilters, onStatusChange, user]);

  useEffect(() => {
    if (!user || user.role !== "admin") {
      setSignupRequests([]);
      setSignupRequestsLoading(false);
      setSignupRequestsStatus(null);
      return;
    }
    setSignupRequestsLoading(true);
    fetchSignupRequests()
      .then((requests) => {
        setSignupRequests(requests);
      })
      .catch((error) => {
        const message = error instanceof Error ? error.message : "Unable to load signup requests.";
        setSignupRequestsStatus(message);
      })
      .finally(() => {
        setSignupRequestsLoading(false);
      });
  }, [user]);

  useEffect(() => {
    if (!user) {
      setUsers([]);
      return;
    }
    refreshUsers().catch(() => {
      setUsers([]);
    });
  }, [refreshUsers, user]);

  useEffect(() => {
    if (!user || user.role !== "admin") return;
    fetchAuditLogs(50)
      .then(setAuditLogs)
      .catch(() => setAuditLogs([]));
  }, [user]);

  useEffect(() => {
    if (!user || user.role !== "admin") {
      setPageUsageSummary(null);
      setPageUsageLoading(false);
      setPageUsageStatus(null);
      setToolUsageSummary(null);
      setToolUsageLoading(false);
      setToolUsageStatus(null);
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    let isActive = true;
    let refreshTimer: number | null = null;
    const loadUpgrades = async () => {
      try {
        const response = await fetchHomeUpgrades();
        if (!isActive) return;
        const next = response.items.length > 0 ? response.items : defaultHomeChangelog;
        setHomeChangelog(normalizeHomeUpgradeItems(next));
        setHomeChangelogUsesDefault(response.items.length === 0);
        const refreshed = new Date(response.generatedOn ?? Date.now());
        setHomeChangelogRefreshedAt(Number.isNaN(refreshed.getTime()) ? new Date().toISOString() : refreshed.toISOString());
      } catch {
        if (!isActive) return;
        setHomeChangelog(defaultHomeChangelog);
        setHomeChangelogUsesDefault(true);
        setHomeChangelogRefreshedAt(new Date().toISOString());
      }
    };
    const scheduleRefresh = () => {
      refreshTimer = window.setTimeout(() => {
        void loadUpgrades().finally(() => {
          if (isActive) scheduleRefresh();
        });
      }, msUntilNextLocalHour());
    };
    void loadUpgrades();
    scheduleRefresh();
    return () => {
      isActive = false;
      if (refreshTimer !== null) {
        window.clearTimeout(refreshTimer);
      }
    };
  }, [defaultHomeChangelog, user]);

  return {
    clientProfile,
    homeShortcutCards,
    notebookRootPath,
    notebookTemplatesRootPath,
    notebookTemplatesSharedRootPath,
    notebookUnfiledFallback,
    marketingSiteUrl,
    marketingSiteLabel,
    entries,
    setEntries,
    registry,
    setRegistry,
    universeRegistry,
    setUniverseRegistry,
    registryTotal,
    registryKindCounts,
    registryQuery,
    setRegistryQuery,
    registryKind,
    setRegistryKind,
    registryMineOnly,
    setRegistryMineOnly,
    registryHasAttachmentsOnly,
    setRegistryHasAttachmentsOnly,
    registryPage,
    setRegistryPage,
    registryPageSize,
    entryFilters,
    setEntryFilters,
    auditLogs,
    homeChangelog,
    homeChangelogRefreshLabel,
    linkableRegistry,
    users,
    user,
    setUser,
    authStatus,
    setAuthStatus,
    signupRequestCreateStatus,
    setSignupRequestCreateStatus,
    signupRequests,
    signupRequestsLoading,
    signupRequestsStatus,
    pageUsageSummary,
    pageUsageLoading,
    pageUsageStatus,
    toolUsageSummary,
    toolUsageLoading,
    toolUsageStatus,
    setSignupRequestsStatus,
    apiKeyStatus,
    setApiKeyStatus,
    passwordResetTestStatus,
    setPasswordResetTestStatus,
    latestApiKey,
    setLatestApiKey,
    refreshRegistry,
    refreshUniverseRegistry,
    refreshLinkableRegistry,
    refreshSignupRequestsForAdmin,
    refreshPageUsageSummary,
    refreshToolUsageSummary,
    refreshUsers
  };
}
