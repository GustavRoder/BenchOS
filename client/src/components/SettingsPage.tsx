import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpDown,
  BarChart3,
  Check,
  Database,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  Palette,
  PenSquare,
  Search,
  Shield,
  SlidersHorizontal
} from "lucide-react";

import LabbookLogo from "./LabbookLogo";
import { AuditLog, Entry, PageUsageSummary, SignupRequest, ToolUsageSummary, User, UserRoleTag } from "../types";
import { formatPageUsageDuration } from "../features/analytics/pageUsage";
import type { DashboardView } from "./DashboardNav";
import { TOOL_CATALOG } from "../features/tools/toolCatalog";
import {
  NOTEBOOK_DIVIDER_VARIANTS,
  type NotebookDividerVariant
} from "../features/notebook/notebookDividerPreferences";

type ThemeDefinition = {
  id: string;
  name: string;
  description: string;
  swatches: string[];
};

type CreateSignupRequestPayload = {
  email: string;
  name: string;
  initials: string;
  roles?: UserRoleTag[];
};

type CreateApiKeyPayload = {
  name: string;
  userEmail: string;
  scopes: string[];
};

type PasswordResetTestPayload = {
  email?: string;
};

type NavPosition = "left" | "right" | "bottom";

type SettingsPageProps = {
  user: User;
  users: User[];
  benchosVersion: string;
  marketingUrl: string | null;
  marketingLabel: string | null;
  currentTheme: string;
  customTheme: Record<string, string> | null;
  themes: ThemeDefinition[];
  sidebarCompact: boolean;
  onThemeSelection: (themeId: string) => void;
  onToggleSidebarCompact: () => void;
  navOrder: DashboardView[];
  navApps: Array<{ id: DashboardView; label: string }>;
  onUpdateNavOrder: (nextOrder: DashboardView[]) => void;
  navPosition: NavPosition;
  onUpdateNavPosition: (nextPosition: NavPosition) => void;
  notebookDividerDefault: NotebookDividerVariant;
  onUpdateNotebookDividerDefault: (nextVariant: NotebookDividerVariant) => void;
  onLogout: () => void;
  canManageAdminTools: boolean;
  onCreateSignupRequest: (payload: CreateSignupRequestPayload) => Promise<void>;
  signupRequestCreateStatus: string | null;
  signupRequests: SignupRequest[];
  signupRequestsLoading: boolean;
  signupRequestsStatus: string | null;
  pageUsageSummary: PageUsageSummary | null;
  pageUsageLoading: boolean;
  pageUsageStatus: string | null;
  onRefreshPageUsageSummary: (days?: number) => Promise<PageUsageSummary | null>;
  toolUsageSummary: ToolUsageSummary | null;
  toolUsageLoading: boolean;
  toolUsageStatus: string | null;
  onRefreshToolUsageSummary: (days?: number) => Promise<ToolUsageSummary | null>;
  onApproveSignupRequest: (requestId: number) => Promise<void>;
  onDenySignupRequest: (requestId: number, payload: { decisionNote?: string }) => Promise<void>;
  onCreateApiKey: (payload: CreateApiKeyPayload) => void;
  apiKeyStatus: string | null;
  latestApiKey: string | null;
  onSendPasswordResetTestEmail: (payload: PasswordResetTestPayload) => Promise<void>;
  passwordResetTestStatus: string | null;
  onChangePassword: (payload: { currentPassword: string; newPassword: string }) => Promise<void>;
  passwordModalTrigger?: number;
  onUpdateUserRoles: (userId: number, roles: UserRoleTag[]) => Promise<User>;
  onDeleteUser: (userId: number) => Promise<void>;
  onOpenImportModal: () => void;
  onOpenRegistryImportModal: () => void;
  onGenerateWeeklySummary: () => void | Promise<void>;
  onExportRegistryCsv: () => void | Promise<void>;
  onGenerateEntryHandoff: (entryIds: number[]) => void | Promise<void>;
  auditLogs: AuditLog[];
  entries: Entry[];
};

const USER_ROLE_OPTIONS: UserRoleTag[] = ["Admin", "Group Leader", "Postdoc", "Student", "Rotation Student"];
type UserManagementRoleFilter = "all" | UserRoleTag;
type UserManagementSortValue = "name_asc" | "name_desc" | "role_asc" | "role_desc";

const SIDEBAR_MENU_SURFACE_CLASS =
  "sidebar-menu-surface !rounded-xl !border !p-2 !backdrop-blur-none";
const SIDEBAR_MENU_HEADER_CLASS =
  "sidebar-menu-header !grid !gap-1 !border-b !px-2 !pb-2 !pt-1 text-[10px] uppercase tracking-[0.12em]";
const SIDEBAR_MENU_ITEM_CLASS =
  "sidebar-menu-item !grid !w-full !grid-cols-[minmax(0,1fr)_auto] !items-center !gap-2 !rounded-lg !border !border-transparent !bg-transparent !px-2 !py-1.5 !text-left !text-[12px]";
const SIDEBAR_MENU_ITEM_ACTIVE_CLASS = "sidebar-menu-item-active";
const SIDEBAR_MENU_CLEAR_BUTTON_CLASS =
  "sidebar-menu-clear-button !w-auto !rounded-full !border !px-2 !py-1 !text-[10px]";

const USER_MANAGEMENT_SORT_OPTIONS: Array<{ value: UserManagementSortValue; label: string }> = [
  { value: "name_asc", label: "Name: A to Z" },
  { value: "name_desc", label: "Name: Z to A" },
  { value: "role_asc", label: "Role: A to Z" },
  { value: "role_desc", label: "Role: Z to A" }
];

type AdminToolCard = {
  id: "user-management" | "page-analytics" | "api-keys" | "password-reset";
  emoji: string;
  title: string;
  summary: string;
  onLaunch: () => void;
};

function normalizeRoles(roles?: UserRoleTag[] | null) {
  return Array.isArray(roles) ? roles : [];
}

function roleSummary(roles?: UserRoleTag[] | null) {
  const normalizedRoles = normalizeRoles(roles);
  return normalizedRoles.length > 0 ? normalizedRoles.join(", ") : "No roles assigned";
}

function getUserManagementSortLabel(value: UserManagementSortValue) {
  return USER_MANAGEMENT_SORT_OPTIONS.find((option) => option.value === value)?.label ?? USER_MANAGEMENT_SORT_OPTIONS[0].label;
}

function summarizeUserTopPages(summary: PageUsageSummary["users"][number]) {
  if (!summary.pages.length) return "No tracked page usage.";
  return summary.pages
    .slice(0, 3)
    .map((item) => `${item.label} (${formatPageUsageDuration(item.activeSeconds)})`)
    .join(", ");
}

const TOOL_METADATA = new Map<string, { label: string; category: string }>(
  TOOL_CATALOG.map((tool) => [tool.id, { label: tool.title, category: tool.category }])
);

function summarizeUserTopTools(summary: ToolUsageSummary["users"][number]) {
  if (!summary.tools.length) return "No tracked tool usage.";
  return summary.tools
    .slice(0, 3)
    .map((item) => `${item.label} (${item.launches})`)
    .join(", ");
}

function RoleChip({
  label,
  active,
  disabled = false,
  onClick,
  tone = "default"
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  tone?: "default" | "status";
}) {
  const className = [
    "settings-role-chip",
    active ? "active" : "",
    tone === "status" ? "status" : "",
    disabled ? "disabled" : ""
  ]
    .filter(Boolean)
    .join(" ");

  if (!onClick) {
    return <span className={className}>{label}</span>;
  }

  return (
    <button className={className} type="button" onClick={onClick} disabled={disabled}>
      {label}
    </button>
  );
}

function ThemeModal({
  open,
  currentTheme,
  customTheme,
  themes,
  onClose,
  onSelect
}: {
  open: boolean;
  currentTheme: string;
  customTheme: Record<string, string> | null;
  themes: ThemeDefinition[];
  onClose: () => void;
  onSelect: (themeId: string) => void;
}) {
  if (!open) return null;
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal settings-theme-modal" onClick={(event) => event.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h3>Themes</h3>
            <p>Select the workspace theme.</p>
          </div>
          <button className="ghost" type="button" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="settings-theme-list">
          {themes.map((theme) => {
            const swatches =
              theme.id === "custom" && customTheme
                ? [
                    customTheme.bg || theme.swatches[0],
                    customTheme.card || theme.swatches[1],
                    customTheme.accent || theme.swatches[2],
                    customTheme["chip-bg"] || theme.swatches[3]
                  ]
                : theme.swatches;
            return (
              <button
                key={theme.id}
                className={`settings-theme-option${currentTheme === theme.id ? " active" : ""}`}
                type="button"
                onClick={() => onSelect(theme.id)}
              >
                <span className="settings-theme-option-name">{theme.name}</span>
                <span className="settings-theme-option-swatches">
                  {swatches.map((color, index) => (
                    <span
                      key={`${theme.id}-swatch-${index}`}
                      className="settings-theme-option-swatch"
                      style={{ background: color }}
                    />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function ApiKeyForm({
  defaultEmail,
  onCreate,
  status,
  token
}: {
  defaultEmail: string;
  onCreate: (payload: CreateApiKeyPayload) => void;
  status: string | null;
  token: string | null;
}) {
  const [name, setName] = useState("");
  const [userEmail, setUserEmail] = useState(defaultEmail);
  const [scopes, setScopes] = useState<string[]>(["registry:read"]);

  useEffect(() => {
    setUserEmail(defaultEmail);
  }, [defaultEmail]);

  const toggleScope = (scope: string) => {
    setScopes((prev) => (prev.includes(scope) ? prev.filter((item) => item !== scope) : [...prev, scope]));
  };

  return (
    <form
      className="settings-admin-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!name.trim() || !userEmail.trim() || scopes.length === 0) return;
        onCreate({ name: name.trim(), userEmail: userEmail.trim(), scopes });
        setName("");
        setScopes(["registry:read"]);
      }}
    >
      <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Key name" required />
      <input value={userEmail} onChange={(event) => setUserEmail(event.target.value)} placeholder="User email" type="email" required />
      <div className="settings-scope-grid">
        {["registry:read", "registry:write", "entries:read", "entries:write"].map((scope) => (
          <button
            key={scope}
            className={`ghost settings-scope-toggle${scopes.includes(scope) ? " active" : ""}`}
            type="button"
            aria-pressed={scopes.includes(scope)}
            onClick={() => toggleScope(scope)}
          >
            {scope}
          </button>
        ))}
      </div>
      <button className="ghost" type="submit">
        Create API key
      </button>
      {token ? <div className="api-key-token">{token}</div> : null}
      {status ? <p className="status">{status}</p> : null}
    </form>
  );
}

function PasswordResetTestForm({
  defaultEmail,
  onSend,
  status
}: {
  defaultEmail: string;
  onSend: (payload: PasswordResetTestPayload) => Promise<void>;
  status: string | null;
}) {
  const [email, setEmail] = useState(defaultEmail);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    setEmail(defaultEmail);
  }, [defaultEmail]);

  return (
    <form
      className="settings-admin-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (sending) return;
        setSending(true);
        void onSend({ email: email.trim() }).finally(() => setSending(false));
      }}
    >
      <input value={email} onChange={(event) => setEmail(event.target.value)} placeholder="Recipient email" type="email" required />
      <button className="ghost" type="submit" disabled={sending}>
        {sending ? "Sending..." : "Send test email"}
      </button>
      {status ? <p className="status">{status}</p> : null}
    </form>
  );
}

function DataHandlingActions({
  onOpenImportModal,
  onOpenRegistryImportModal,
  onGenerateWeeklySummary,
  onExportRegistryCsv,
  onOpenEntryHandoff
}: {
  onOpenImportModal: () => void;
  onOpenRegistryImportModal: () => void;
  onGenerateWeeklySummary: () => void | Promise<void>;
  onExportRegistryCsv: () => void | Promise<void>;
  onOpenEntryHandoff: () => void;
}) {
  return (
    <div className="settings-data-actions">
      <button className="ghost" type="button" onClick={onOpenImportModal}>
        Import into notebook
      </button>
      <button className="ghost" type="button" onClick={onOpenRegistryImportModal}>
        Import into registry
      </button>
      <button className="ghost" type="button" onClick={() => void Promise.resolve(onGenerateWeeklySummary())}>
        Export weekly summary
      </button>
      <button className="ghost" type="button" onClick={() => void Promise.resolve(onExportRegistryCsv())}>
        Export registry CSV
      </button>
      <button className="ghost" type="button" onClick={onOpenEntryHandoff}>
        Export entry handoff
      </button>
    </div>
  );
}

function NotebookDividerPreferencePreview({
  variant,
  selected,
  onSelect
}: {
  variant: (typeof NOTEBOOK_DIVIDER_VARIANTS)[number];
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      className={`settings-theme-option settings-divider-preview-card${selected ? " active" : ""}`}
      type="button"
      onClick={onSelect}
    >
      <span className="settings-divider-preview-copy">
        <span className="settings-theme-option-name">{variant.label}</span>
        <span className="settings-theme-option-description">{variant.description}</span>
      </span>
      <span className="settings-divider-preview-surface editor" aria-hidden="true">
        <span className={`notebook-divider-node variant-${variant.value} has-title has-meta`}>
          <span className="notebook-divider-line" />
          <span className="notebook-divider-card">
            <span className="notebook-divider-title">Protein Purification</span>
            <span className="notebook-divider-meta">April 15, 2026 · SEC</span>
          </span>
          <span className="notebook-divider-line" />
        </span>
      </span>
    </button>
  );
}

export default function SettingsPage({
  user,
  users,
  benchosVersion,
  currentTheme,
  customTheme,
  themes,
  onThemeSelection,
  notebookDividerDefault,
  onUpdateNotebookDividerDefault,
  onLogout,
  canManageAdminTools,
  onCreateSignupRequest,
  signupRequestCreateStatus,
  signupRequests,
  signupRequestsLoading,
  signupRequestsStatus,
  pageUsageSummary,
  pageUsageLoading,
  pageUsageStatus,
  onRefreshPageUsageSummary,
  toolUsageSummary,
  toolUsageLoading,
  toolUsageStatus,
  onRefreshToolUsageSummary,
  onApproveSignupRequest,
  onDenySignupRequest,
  onCreateApiKey,
  apiKeyStatus,
  latestApiKey,
  onSendPasswordResetTestEmail,
  passwordResetTestStatus,
  onChangePassword,
  passwordModalTrigger = 0,
  onUpdateUserRoles,
  onDeleteUser,
  onOpenImportModal,
  onOpenRegistryImportModal,
  onGenerateWeeklySummary,
  onExportRegistryCsv,
  onGenerateEntryHandoff,
  entries
}: SettingsPageProps) {
  const safeUsers = Array.isArray(users) ? users : [];
  const safeSignupRequests = Array.isArray(signupRequests) ? signupRequests : [];
  const safeEntries = Array.isArray(entries) ? entries : [];
  const [themeModalOpen, setThemeModalOpen] = useState(false);
  const [notebookPreferencesModalOpen, setNotebookPreferencesModalOpen] = useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [dataHandlingModalOpen, setDataHandlingModalOpen] = useState(false);
  const [adminToolsOpen, setAdminToolsOpen] = useState(false);
  const [userManagementModalOpen, setUserManagementModalOpen] = useState(false);
  const [pageAnalyticsModalOpen, setPageAnalyticsModalOpen] = useState(false);
  const [apiKeyModalOpen, setApiKeyModalOpen] = useState(false);
  const [passwordResetTestModalOpen, setPasswordResetTestModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordStatus, setPasswordStatus] = useState<string | null>(null);
  const [passwordSubmitting, setPasswordSubmitting] = useState(false);
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [reloginCountdown, setReloginCountdown] = useState<number | null>(null);
  const [handoffModalOpen, setHandoffModalOpen] = useState(false);
  const [handoffSearch, setHandoffSearch] = useState("");
  const [handoffSubmitting, setHandoffSubmitting] = useState(false);
  const [handoffSelectedEntryIds, setHandoffSelectedEntryIds] = useState<number[]>([]);
  const [inviteName, setInviteName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteInitials, setInviteInitials] = useState("");
  const [inviteRoles, setInviteRoles] = useState<UserRoleTag[]>([]);
  const [inviteSubmitting, setInviteSubmitting] = useState(false);
  const [roleDrafts, setRoleDrafts] = useState<Record<number, UserRoleTag[]>>({});
  const [savingUserId, setSavingUserId] = useState<number | null>(null);
  const [removingUserId, setRemovingUserId] = useState<number | null>(null);
  const [userManagementStatus, setUserManagementStatus] = useState<string | null>(null);
  const [requestActionId, setRequestActionId] = useState<number | null>(null);
  const [userSearchValue, setUserSearchValue] = useState("");
  const [userRoleFilter, setUserRoleFilter] = useState<UserManagementRoleFilter>("all");
  const [userSortValue, setUserSortValue] = useState<UserManagementSortValue>("name_asc");
  const [userFilterMenuOpen, setUserFilterMenuOpen] = useState(false);
  const [userSortMenuOpen, setUserSortMenuOpen] = useState(false);
  const [pageUsageDays, setPageUsageDays] = useState(30);
  const userManagementToolbarRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setRoleDrafts(Object.fromEntries(safeUsers.map((item) => [item.id, [...normalizeRoles(item.roles)].sort()])));
  }, [safeUsers]);

  useEffect(() => {
    if (!userFilterMenuOpen && !userSortMenuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (userManagementToolbarRef.current?.contains(target)) return;
      setUserFilterMenuOpen(false);
      setUserSortMenuOpen(false);
    };
    window.addEventListener("pointerdown", handlePointerDown);
    return () => window.removeEventListener("pointerdown", handlePointerDown);
  }, [userFilterMenuOpen, userSortMenuOpen]);

  useEffect(() => {
    if (reloginCountdown === null) return;
    if (reloginCountdown === 0) {
      setReloginCountdown(null);
      onLogout();
      return;
    }
    const timer = window.setTimeout(() => {
      setReloginCountdown((prev) => (prev === null ? null : Math.max(prev - 1, 0)));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [onLogout, reloginCountdown]);

  useEffect(() => {
    if (passwordModalTrigger <= 0) return;
    setAdminToolsOpen(false);
    setPasswordModalOpen(true);
  }, [passwordModalTrigger]);

  useEffect(() => {
    if (!adminToolsOpen || !canManageAdminTools || !pageAnalyticsModalOpen) return;
    void onRefreshPageUsageSummary(pageUsageDays);
    void onRefreshToolUsageSummary(pageUsageDays);
  }, [adminToolsOpen, canManageAdminTools, onRefreshPageUsageSummary, onRefreshToolUsageSummary, pageAnalyticsModalOpen, pageUsageDays]);

  const resetPasswordState = () => {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setPasswordStatus(null);
    setShowCurrentPassword(false);
    setShowNewPassword(false);
    setShowConfirmPassword(false);
    setPasswordSubmitting(false);
  };

  const sortedEntries = useMemo(
    () => [...safeEntries].sort((a, b) => Date.parse(b.updatedAt || b.createdAt) - Date.parse(a.updatedAt || a.createdAt)),
    [safeEntries]
  );
  const handoffQuery = handoffSearch.trim().toLowerCase();
  const visibleHandoffEntries = useMemo(
    () =>
      sortedEntries.filter((entry) => {
        if (!handoffQuery) return true;
        const haystack = [entry.id.toString(), entry.title || "", entry.project || "", entry.tags?.join(" ") || ""]
          .join(" ")
          .toLowerCase();
        return haystack.includes(handoffQuery);
      }),
    [handoffQuery, sortedEntries]
  );
  const selectedHandoffSet = new Set(handoffSelectedEntryIds);
  const allVisibleHandoffSelected =
    visibleHandoffEntries.length > 0 && visibleHandoffEntries.every((entry) => selectedHandoffSet.has(entry.id));
  const pendingRequests = safeSignupRequests.filter((request) => request.status === "pending");

  const toggleInviteRole = (role: UserRoleTag) => {
    setInviteRoles((prev) => (prev.includes(role) ? prev.filter((item) => item !== role) : [...prev, role]));
  };

  const toggleUserRoleDraft = async (item: User, role: UserRoleTag) => {
    if (savingUserId === item.id || removingUserId === item.id) return;
    const previousRoles = [...(roleDrafts[item.id] ?? normalizeRoles(item.roles))];
    const nextRoles = previousRoles.includes(role)
      ? previousRoles.filter((itemRole) => itemRole !== role)
      : [...previousRoles, role];
    setRoleDrafts((prev) => ({ ...prev, [item.id]: nextRoles }));
    setSavingUserId(item.id);
    setUserManagementStatus(null);
    try {
      await onUpdateUserRoles(item.id, [...nextRoles].sort());
    } catch (error) {
      setRoleDrafts((prev) => ({ ...prev, [item.id]: previousRoles }));
      setUserManagementStatus(error instanceof Error ? error.message : "Unable to update roles.");
    } finally {
      setSavingUserId(null);
    }
  };

  const handleDeleteUser = async (item: User) => {
    if (removingUserId === item.id || savingUserId === item.id) return;
    if (item.id === user.id) {
      setUserManagementStatus("You cannot remove the current user.");
      return;
    }
    const confirmed = window.confirm(`Remove ${item.name}? This will delete their account and revoke their access.`);
    if (!confirmed) return;
    setRemovingUserId(item.id);
    setUserManagementStatus(null);
    try {
      await onDeleteUser(item.id);
      setUserManagementStatus("User removed.");
    } catch (error) {
      setUserManagementStatus(error instanceof Error ? error.message : "Unable to remove user.");
    } finally {
      setRemovingUserId(null);
    }
  };

  const openEntryHandoffModal = () => {
    setDataHandlingModalOpen(false);
    setHandoffModalOpen(true);
    setHandoffSearch("");
    setHandoffSelectedEntryIds([]);
  };

  const runHandoffGeneration = async () => {
    if (handoffSelectedEntryIds.length === 0 || handoffSubmitting) return;
    setHandoffSubmitting(true);
    try {
      await Promise.resolve(onGenerateEntryHandoff(handoffSelectedEntryIds));
      setHandoffModalOpen(false);
      setHandoffSearch("");
      setHandoffSelectedEntryIds([]);
    } finally {
      setHandoffSubmitting(false);
    }
  };

  const accountRows = [
    { label: "Version", value: `v${benchosVersion}` },
    { label: "Name", value: user.name },
    { label: "Email", value: user.email },
    { label: "Roles", value: roleSummary(user.roles) }
  ];
  const filteredUsers = useMemo(() => {
    const normalizedSearch = userSearchValue.trim().toLowerCase();
    const matchingUsers = safeUsers.filter((item) => {
      const roles = normalizeRoles(item.roles);
      if (userRoleFilter !== "all" && !roles.includes(userRoleFilter)) return false;
      if (!normalizedSearch) return true;
      const haystack = [item.name, item.email, roleSummary(roles)].join(" ").toLowerCase();
      return haystack.includes(normalizedSearch);
    });
    const sortedUsers = [...matchingUsers];
    sortedUsers.sort((left, right) => {
      const leftRoles = roleSummary(normalizeRoles(left.roles));
      const rightRoles = roleSummary(normalizeRoles(right.roles));
      if (userSortValue === "name_desc") return right.name.localeCompare(left.name);
      if (userSortValue === "role_asc") return leftRoles.localeCompare(rightRoles) || left.name.localeCompare(right.name);
      if (userSortValue === "role_desc") return rightRoles.localeCompare(leftRoles) || left.name.localeCompare(right.name);
      return left.name.localeCompare(right.name);
    });
    return sortedUsers;
  }, [safeUsers, userRoleFilter, userSearchValue, userSortValue]);
  const activeUserFilterCount = userRoleFilter === "all" ? 0 : 1;
  const selectedUserSortLabel = getUserManagementSortLabel(userSortValue);
  const usagePages = pageUsageSummary?.pages ?? [];
  const mostUsedPages = usagePages.filter((item) => item.visits > 0).slice(0, 5);
  const leastUsedPages = [...usagePages]
    .sort(
      (left, right) =>
        left.activeSeconds - right.activeSeconds ||
        left.visits - right.visits ||
        left.label.localeCompare(right.label)
    )
    .slice(0, 5);
  const usageTools =
    toolUsageSummary?.tools.map((item) => {
      const metadata = TOOL_METADATA.get(item.toolId);
      return {
        toolId: item.toolId,
        label: metadata?.label ?? item.toolId,
        category: metadata?.category ?? "Tool",
        launches: item.launches,
        userCount: item.userCount
      };
    }) ?? [];
  const mostUsedTools = usageTools.filter((item) => item.launches > 0).slice(0, 5);
  const leastUsedTools = [...usageTools]
    .sort((left, right) => left.launches - right.launches || left.label.localeCompare(right.label))
    .slice(0, 5);
  const toolUsers =
    toolUsageSummary?.users.map((summary) => ({
      ...summary,
      tools: summary.tools.map((item) => {
        const metadata = TOOL_METADATA.get(item.toolId);
        return {
          toolId: item.toolId,
          label: metadata?.label ?? item.toolId,
          category: metadata?.category ?? "Tool",
          launches: item.launches
        };
      })
    })) ?? [];
  const adminToolCards: AdminToolCard[] = [
    {
      id: "user-management",
      emoji: "👥",
      title: "User management",
      summary: "Manage current users, assigned roles,\npending signup requests, and invitations.",
      onLaunch: () => setUserManagementModalOpen(true)
    },
    {
      id: "page-analytics",
      emoji: "📊",
      title: "Page analytics",
      summary: "Review most-used and least-used pages,\nplus per-user adoption across the workspace.",
      onLaunch: () => setPageAnalyticsModalOpen(true)
    },
    {
      id: "api-keys",
      emoji: "🔑",
      title: "API keys",
      summary: "Create scoped access tokens for CLI use\nand external integrations.",
      onLaunch: () => setApiKeyModalOpen(true)
    },
    {
      id: "password-reset",
      emoji: "✉️",
      title: "Password reset test",
      summary: "Send a test reset email without changing\nany account password.",
      onLaunch: () => setPasswordResetTestModalOpen(true)
    }
  ];

  return (
    <section
      className={`reports-view full content-page settings-view settings-apple-view${
        adminToolsOpen && canManageAdminTools ? " settings-admin-open" : " settings-main-open"
      }`}
    >
      {adminToolsOpen && canManageAdminTools ? (
        <div className="settings-admin-shell">
          <div className="settings-admin-header">
            <button className="ghost" type="button" onClick={() => setAdminToolsOpen(false)}>
              Back
            </button>
            <div className="settings-admin-header-copy">
              <h2>Admin tools</h2>
              <span aria-hidden="true" className="settings-admin-header-separator">
                |
              </span>
              <p>Manage users, access roles, API keys, data handling, and password reset delivery.</p>
            </div>
          </div>

          <div className="tools-card-grid settings-admin-card-grid">
            {adminToolCards.map((tool) => (
              <button
                key={tool.id}
                type="button"
                className="tool-store-card settings-admin-tool-card"
                onClick={tool.onLaunch}
              >
                <div className="tool-store-title-row">
                  <div className="tool-store-title-group">
                    <span className="tool-store-emoji" aria-hidden="true">
                      {tool.emoji}
                    </span>
                    <div>
                      <h3>{tool.title}</h3>
                    </div>
                  </div>
                </div>
                <p className="tool-store-summary">{tool.summary}</p>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="settings-about-shell">
          <div className="settings-about-hero">
            <LabbookLogo size={84} className="settings-about-logo" />
            <h1>BenchOS</h1>
            <div className="settings-about-links">
              <a href="https://github.com/your-org/BenchOS" target="_blank" rel="noreferrer">
                GitHub
              </a>
              <span aria-hidden="true" className="settings-about-links-separator">
                |
              </span>
              <a href="http://benchos.ai" target="_blank" rel="noreferrer">
                Website
              </a>
            </div>
          </div>

          <div className="settings-account-summary">
            {accountRows.map((row) => (
              <div key={row.label} className="settings-account-row">
                <span>{`${row.label}:`}</span>
                <strong>{row.value}</strong>
              </div>
            ))}
          </div>

          <div className="settings-action-row">
            <button className="ghost" type="button" onClick={() => setPasswordModalOpen(true)}>
              <KeyRound size={14} />
              <span>Change password</span>
            </button>
            <button className="ghost" type="button" onClick={onLogout}>
              <LogOut size={14} />
              <span>Sign out</span>
            </button>
            <button className="ghost" type="button" onClick={() => setThemeModalOpen(true)}>
              <Palette size={14} />
              <span>Themes</span>
            </button>
            <button className="ghost" type="button" onClick={() => setNotebookPreferencesModalOpen(true)}>
              <PenSquare size={14} />
              <span>Notebook</span>
            </button>
            <button className="ghost" type="button" onClick={() => setDataHandlingModalOpen(true)}>
              <Database size={14} />
              <span>Data handling</span>
            </button>
            {canManageAdminTools ? (
              <button className="ghost" type="button" onClick={() => setAdminToolsOpen(true)}>
                <Shield size={14} />
                <span>Admin tools</span>
              </button>
            ) : null}
          </div>
        </div>
      )}

      <ThemeModal
        open={themeModalOpen}
        currentTheme={currentTheme}
        customTheme={customTheme}
        themes={themes}
        onClose={() => setThemeModalOpen(false)}
        onSelect={onThemeSelection}
      />

      {notebookPreferencesModalOpen ? (
        <div className="modal-backdrop" onClick={() => setNotebookPreferencesModalOpen(false)}>
          <div className="modal settings-data-modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>Notebook preferences</h3>
                <p>Choose the default divider style used when inserting new notebook dividers.</p>
              </div>
              <button className="ghost" type="button" onClick={() => setNotebookPreferencesModalOpen(false)}>
                Close
              </button>
            </div>
            <div className="settings-theme-list">
              {NOTEBOOK_DIVIDER_VARIANTS.map((variant) => (
                <NotebookDividerPreferencePreview
                  key={variant.value}
                  variant={variant}
                  selected={notebookDividerDefault === variant.value}
                  onSelect={() => onUpdateNotebookDividerDefault(variant.value)}
                />
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {dataHandlingModalOpen ? (
        <div className="modal-backdrop" onClick={() => setDataHandlingModalOpen(false)}>
          <div className="modal settings-data-modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>Data handling</h3>
                <p>Import notebook and registry content, then export summaries and handoffs.</p>
              </div>
              <button className="ghost" type="button" onClick={() => setDataHandlingModalOpen(false)}>
                Close
              </button>
            </div>
            <DataHandlingActions
              onOpenImportModal={onOpenImportModal}
              onOpenRegistryImportModal={onOpenRegistryImportModal}
              onGenerateWeeklySummary={onGenerateWeeklySummary}
              onExportRegistryCsv={onExportRegistryCsv}
              onOpenEntryHandoff={openEntryHandoffModal}
            />
          </div>
        </div>
      ) : null}

      {userManagementModalOpen ? (
        <div className="modal-backdrop" onClick={() => setUserManagementModalOpen(false)}>
          <div className="modal settings-admin-modal settings-admin-modal-wide settings-admin-modal-analytics" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>User management</h3>
                <p>Current users, assigned roles, pending signup requests, and invitations.</p>
              </div>
              <button className="ghost" type="button" onClick={() => setUserManagementModalOpen(false)}>
                Close
              </button>
            </div>

            <div className="settings-panel-toolbar-row">
              <div ref={userManagementToolbarRef} className="settings-panel-toolbar">
                <label className="sidebar-search-input settings-panel-search-input">
                  <Search size={14} />
                  <input
                    type="search"
                    placeholder="Search users"
                    value={userSearchValue}
                    onChange={(event) => setUserSearchValue(event.target.value)}
                  />
                </label>
                <div className="settings-panel-toolbar-actions">
                  <div className="settings-panel-menu-anchor">
                    <button
                      className={`sidebar-toolbar-button settings-panel-toolbar-button${userFilterMenuOpen ? " active" : ""}${activeUserFilterCount > 0 ? " has-badge" : ""}`}
                      type="button"
                      onClick={() => {
                        setUserSortMenuOpen(false);
                        setUserFilterMenuOpen((current) => !current);
                      }}
                    >
                      <SlidersHorizontal size={14} />
                      <span className="sidebar-toolbar-label">Filter</span>
                      {activeUserFilterCount > 0 ? <span className="sidebar-toolbar-badge">{activeUserFilterCount}</span> : null}
                    </button>
                    {userFilterMenuOpen ? (
                      <div className={`context-menu sidebar-control-menu ${SIDEBAR_MENU_SURFACE_CLASS} settings-panel-menu`}>
                        <div className={`context-menu-header ${SIDEBAR_MENU_HEADER_CLASS}`}>
                          <span>Filter</span>
                          <strong>{userRoleFilter === "all" ? "All roles" : userRoleFilter}</strong>
                        </div>
                        <div className="sidebar-control-section gap-2">
                          <div className="sidebar-control-section-header">
                            <span>Role</span>
                            {userRoleFilter !== "all" ? (
                              <button
                                type="button"
                                className={SIDEBAR_MENU_CLEAR_BUTTON_CLASS}
                                onClick={() => setUserRoleFilter("all")}
                              >
                                Clear
                              </button>
                            ) : null}
                          </div>
                          <div className="sidebar-option-list gap-2">
                            <button
                              type="button"
                              className={`${SIDEBAR_MENU_ITEM_CLASS}${userRoleFilter === "all" ? ` ${SIDEBAR_MENU_ITEM_ACTIVE_CLASS}` : ""}`}
                              onClick={() => {
                                setUserRoleFilter("all");
                                setUserFilterMenuOpen(false);
                              }}
                            >
                              <span className="sidebar-option-copy !grid-cols-[minmax(0,1fr)] !items-center !gap-2">
                                <span className="sidebar-option-title">All roles</span>
                              </span>
                              {userRoleFilter === "all" ? <Check size={14} /> : null}
                            </button>
                            {USER_ROLE_OPTIONS.map((role) => (
                              <button
                                key={`user-role-filter-modal-${role}`}
                                type="button"
                                className={`${SIDEBAR_MENU_ITEM_CLASS}${userRoleFilter === role ? ` ${SIDEBAR_MENU_ITEM_ACTIVE_CLASS}` : ""}`}
                                onClick={() => {
                                  setUserRoleFilter(role);
                                  setUserFilterMenuOpen(false);
                                }}
                              >
                                <span className="sidebar-option-copy !grid-cols-[minmax(0,1fr)] !items-center !gap-2">
                                  <span className="sidebar-option-title">{role}</span>
                                </span>
                                {userRoleFilter === role ? <Check size={14} /> : null}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    ) : null}
                  </div>
                  <div className="settings-panel-menu-anchor">
                    <button
                      className={`sidebar-toolbar-button settings-panel-toolbar-button${userSortMenuOpen ? " active" : ""}`}
                      type="button"
                      onClick={() => {
                        setUserFilterMenuOpen(false);
                        setUserSortMenuOpen((current) => !current);
                      }}
                    >
                      <ArrowUpDown size={14} />
                      <span className="sidebar-toolbar-label">Sort</span>
                    </button>
                    {userSortMenuOpen ? (
                      <div className={`context-menu sidebar-control-menu ${SIDEBAR_MENU_SURFACE_CLASS} settings-panel-menu`}>
                        <div className={`context-menu-header ${SIDEBAR_MENU_HEADER_CLASS}`}>
                          <span>Sort</span>
                          <strong>{selectedUserSortLabel}</strong>
                        </div>
                        <div className="sidebar-option-list !max-h-none !overflow-visible">
                          {USER_MANAGEMENT_SORT_OPTIONS.map((option) => (
                            <button
                              key={`user-sort-modal-${option.value}`}
                              type="button"
                              className={`${SIDEBAR_MENU_ITEM_CLASS}${userSortValue === option.value ? ` ${SIDEBAR_MENU_ITEM_ACTIVE_CLASS}` : ""}`}
                              onClick={() => {
                                setUserSortValue(option.value);
                                setUserSortMenuOpen(false);
                              }}
                            >
                              <span className="sidebar-option-copy !grid-cols-[18px_minmax(0,1fr)] !items-center !gap-2">
                                <span className="sidebar-menu-icon-chip flex h-[18px] w-[18px] items-center justify-center rounded-md">
                                  <ArrowUpDown size={12} />
                                </span>
                                <span className="sidebar-option-title">{option.label}</span>
                              </span>
                              {userSortValue === option.value ? <Check size={14} /> : null}
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>

            <div className="settings-user-management-list settings-admin-modal-scroll">
              {filteredUsers.length === 0 ? <div className="empty">No users match this search.</div> : null}
              {filteredUsers.map((item) => {
                const baseRoles = normalizeRoles(item.roles);
                const draftRoles = roleDrafts[item.id] ?? baseRoles;
                const userIsBusy = savingUserId === item.id || removingUserId === item.id;
                return (
                  <article key={`modal-user-${item.id}`} className="settings-user-card settings-user-card-inline">
                    <div className="settings-user-card-main">
                      <div className="settings-user-card-identity">
                        <strong>{item.name}</strong>
                        <span>{item.email}</span>
                      </div>
                      <div className="settings-role-chip-row">
                        {USER_ROLE_OPTIONS.map((role) => (
                          <RoleChip
                            key={`modal-${item.id}-${role}`}
                            label={role}
                            active={draftRoles.includes(role)}
                            disabled={userIsBusy}
                            onClick={() => void toggleUserRoleDraft(item, role)}
                          />
                        ))}
                      </div>
                    </div>
                    <div className="settings-user-card-tools">
                      {item.id === user.id ? <span className="settings-user-card-note">Current user</span> : null}
                      {savingUserId === item.id ? <span className="settings-user-card-note">Saving...</span> : null}
                      {item.id !== user.id ? (
                        <button className="danger" type="button" disabled={userIsBusy} onClick={() => void handleDeleteUser(item)}>
                          {removingUserId === item.id ? "Removing..." : "Remove"}
                        </button>
                      ) : null}
                    </div>
                  </article>
                );
              })}

              {signupRequestsLoading ? <div className="empty">Loading signup requests...</div> : null}
              {pendingRequests.map((request) => {
                const requestRoles = normalizeRoles(request.roles);
                return (
                  <article key={`modal-request-${request.id}`} className="settings-user-card requested">
                    <div className="settings-user-card-header">
                      <div>
                        <strong>{request.name}</strong>
                        <span>{request.email}</span>
                      </div>
                      <span className="settings-user-card-note">{new Date(request.requestedAt).toLocaleDateString()}</span>
                    </div>
                    <div className="settings-role-chip-row">
                      <RoleChip label="Requested signup" active tone="status" />
                      {requestRoles.map((role) => (
                        <RoleChip key={`modal-request-role-${request.id}-${role}`} label={role} active tone="status" />
                      ))}
                    </div>
                    <div className="settings-user-card-actions">
                      <span className="muted">Awaiting review</span>
                      <div className="settings-inline-actions">
                        <button
                          className="ghost"
                          type="button"
                          disabled={requestActionId === request.id}
                          onClick={() => {
                            setRequestActionId(request.id);
                            void onApproveSignupRequest(request.id).finally(() => setRequestActionId(null));
                          }}
                        >
                          {requestActionId === request.id ? "Working..." : "Approve"}
                        </button>
                        <button
                          className="ghost"
                          type="button"
                          disabled={requestActionId === request.id}
                          onClick={() => {
                            setRequestActionId(request.id);
                            void onDenySignupRequest(request.id, {}).finally(() => setRequestActionId(null));
                          }}
                        >
                          {requestActionId === request.id ? "Working..." : "Deny"}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            {userManagementStatus ? <p className="status">{userManagementStatus}</p> : null}
            {signupRequestsStatus ? <p className="status">{signupRequestsStatus}</p> : null}

            <div className="settings-panel-heading invite">
              <div className="settings-panel-heading-copy">
                <h3>Invite user</h3>
                <span aria-hidden="true" className="settings-panel-heading-separator">
                  |
                </span>
                <p>Create a signup request with initial roles.</p>
              </div>
            </div>

            <form
              className="settings-admin-form settings-invite-form"
              onSubmit={(event) => {
                event.preventDefault();
                if (inviteSubmitting) return;
                setInviteSubmitting(true);
                void onCreateSignupRequest({
                  name: inviteName.trim(),
                  email: inviteEmail.trim(),
                  initials: inviteInitials.trim().toUpperCase(),
                  roles: inviteRoles
                })
                  .then(() => {
                    setInviteName("");
                    setInviteEmail("");
                    setInviteInitials("");
                    setInviteRoles([]);
                  })
                  .finally(() => setInviteSubmitting(false));
              }}
            >
              <input className="settings-invite-name" value={inviteName} onChange={(event) => setInviteName(event.target.value)} placeholder="Full name" required />
              <input className="settings-invite-email" value={inviteEmail} onChange={(event) => setInviteEmail(event.target.value)} placeholder="Email" type="email" required />
              <input className="settings-invite-initials" value={inviteInitials} onChange={(event) => setInviteInitials(event.target.value.toUpperCase())} placeholder="Initials" required />
              <div className="settings-role-chip-row settings-invite-roles">
                {USER_ROLE_OPTIONS.map((role) => (
                  <RoleChip key={`modal-invite-${role}`} label={role} active={inviteRoles.includes(role)} disabled={inviteSubmitting} onClick={() => toggleInviteRole(role)} />
                ))}
              </div>
              <button className="ghost settings-invite-submit" type="submit" disabled={inviteSubmitting}>
                {inviteSubmitting ? "Submitting..." : "Invite signup"}
              </button>
            </form>
            {signupRequestCreateStatus ? <p className="status">{signupRequestCreateStatus}</p> : null}
          </div>
        </div>
      ) : null}

      {pageAnalyticsModalOpen ? (
        <div className="modal-backdrop" onClick={() => setPageAnalyticsModalOpen(false)}>
          <div className="modal settings-admin-modal settings-admin-modal-wide settings-admin-modal-analytics" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>Page analytics</h3>
                <p>Most used pages, least used pages, and per-user product adoption.</p>
              </div>
              <button className="ghost" type="button" onClick={() => setPageAnalyticsModalOpen(false)}>
                Close
              </button>
            </div>

            <div className="settings-analytics-modal-body">
              <div className="settings-analytics-toolbar">
                <div className="flex flex-wrap items-center gap-2">
                  {[7, 30, 90].map((days) => (
                    <button
                      key={`usage-range-modal-${days}`}
                      type="button"
                      className={`ghost${pageUsageDays === days ? " active" : ""}`}
                      onClick={() => setPageUsageDays(days)}
                    >
                      Last {days}d
                    </button>
                  ))}
                </div>
                <button
                  className="ghost"
                  type="button"
                  onClick={() => {
                    void onRefreshPageUsageSummary(pageUsageDays);
                    void onRefreshToolUsageSummary(pageUsageDays);
                  }}
                >
                  <BarChart3 size={14} />
                  <span>Refresh</span>
                </button>
              </div>

              <div className="settings-analytics-summary-grid">
                <div className="settings-analytics-summary-card">
                  <div className="settings-analytics-summary-label">Visits</div>
                  <div className="settings-analytics-summary-value">
                    {pageUsageSummary?.totals.visits.toLocaleString() ?? "0"}
                  </div>
                </div>
                <div className="settings-analytics-summary-card">
                  <div className="settings-analytics-summary-label">Active time</div>
                  <div className="settings-analytics-summary-value">
                    {formatPageUsageDuration(pageUsageSummary?.totals.activeSeconds ?? 0)}
                  </div>
                </div>
                <div className="settings-analytics-summary-card">
                  <div className="settings-analytics-summary-label">Users</div>
                  <div className="settings-analytics-summary-value">
                    {pageUsageSummary?.totals.userCount.toLocaleString() ?? "0"}
                  </div>
                </div>
                <div className="settings-analytics-summary-card">
                  <div className="settings-analytics-summary-label">Tool launches</div>
                  <div className="settings-analytics-summary-value">
                    {toolUsageSummary?.totals.launches.toLocaleString() ?? "0"}
                  </div>
                </div>
              </div>

              {pageUsageLoading ? <p className="status">Loading page usage analytics...</p> : null}
              {pageUsageStatus ? <p className="status">{pageUsageStatus}</p> : null}
              {toolUsageLoading ? <p className="status">Loading tool usage analytics...</p> : null}
              {toolUsageStatus ? <p className="status">{toolUsageStatus}</p> : null}

              <div className="settings-analytics-sections">
                <div className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4">
                  <div className="mb-3 text-sm font-semibold text-[var(--ink)]">Most used pages</div>
                  <div className="space-y-2">
                    {mostUsedPages.length === 0 ? <div className="empty">No page activity recorded yet.</div> : null}
                    {mostUsedPages.map((item) => (
                      <div key={`modal-most-used-${item.page}`} className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--bg-alt)] px-3 py-2 text-sm">
                        <div>
                          <div className="font-medium text-[var(--ink)]">{item.label}</div>
                          <div className="text-[var(--muted)]">{item.visits} visits</div>
                        </div>
                        <div className="text-right text-[var(--muted)]">{formatPageUsageDuration(item.activeSeconds)}</div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4">
                  <div className="mb-3 text-sm font-semibold text-[var(--ink)]">Least used pages</div>
                  <div className="space-y-2">
                    {leastUsedPages.map((item) => (
                      <div key={`modal-least-used-${item.page}`} className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--bg-alt)] px-3 py-2 text-sm">
                        <div>
                          <div className="font-medium text-[var(--ink)]">{item.label}</div>
                          <div className="text-[var(--muted)]">{item.visits} visits</div>
                        </div>
                        <div className="text-right text-[var(--muted)]">{formatPageUsageDuration(item.activeSeconds)}</div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4">
                  <div className="mb-3 text-sm font-semibold text-[var(--ink)]">Most used tools</div>
                  <div className="space-y-2">
                    {mostUsedTools.length === 0 ? <div className="empty">No tool launches recorded yet.</div> : null}
                    {mostUsedTools.map((item) => (
                      <div key={`modal-most-used-tool-${item.toolId}`} className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--bg-alt)] px-3 py-2 text-sm">
                        <div>
                          <div className="font-medium text-[var(--ink)]">{item.label}</div>
                          <div className="text-[var(--muted)]">{item.launches} launches</div>
                        </div>
                        <div className="text-right text-[var(--muted)]">{item.userCount} users</div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4">
                  <div className="mb-3 text-sm font-semibold text-[var(--ink)]">Least used tools</div>
                  <div className="space-y-2">
                    {leastUsedTools.length === 0 ? <div className="empty">No tool launches recorded yet.</div> : null}
                    {leastUsedTools.map((item) => (
                      <div key={`modal-least-used-tool-${item.toolId}`} className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--bg-alt)] px-3 py-2 text-sm">
                        <div>
                          <div className="font-medium text-[var(--ink)]">{item.label}</div>
                          <div className="text-[var(--muted)]">{item.launches} launches</div>
                        </div>
                        <div className="text-right text-[var(--muted)]">{item.category}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4">
                <div className="mb-3 text-sm font-semibold text-[var(--ink)]">Per-user usage</div>
                <div className="space-y-2">
                  {pageUsageSummary?.users.length ? null : <div className="empty">No user-level analytics recorded yet.</div>}
                  {pageUsageSummary?.users.map((item) => (
                    <article key={`modal-page-usage-user-${item.userId}`} className="rounded-lg border border-[var(--border)] bg-[var(--bg-alt)] px-3 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-medium text-[var(--ink)]">{item.userName}</div>
                          <div className="text-xs text-[var(--muted)]">{item.userEmail}</div>
                        </div>
                        <div className="text-right text-xs text-[var(--muted)]">
                          <div>{item.visits} visits</div>
                          <div>{formatPageUsageDuration(item.activeSeconds)}</div>
                        </div>
                      </div>
                      <div className="mt-2 text-xs text-[var(--muted)]">{summarizeUserTopPages(item)}</div>
                    </article>
                  ))}
                </div>
              </div>

              <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4">
                <div className="mb-3 text-sm font-semibold text-[var(--ink)]">Per-user tool usage</div>
                <div className="space-y-2">
                  {toolUsers.length ? null : <div className="empty">No user-level tool analytics recorded yet.</div>}
                  {toolUsers.map((item) => (
                    <article key={`modal-tool-usage-user-${item.userId}`} className="rounded-lg border border-[var(--border)] bg-[var(--bg-alt)] px-3 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-medium text-[var(--ink)]">{item.userName}</div>
                          <div className="text-xs text-[var(--muted)]">{item.userEmail}</div>
                        </div>
                        <div className="text-right text-xs text-[var(--muted)]">
                          <div>{item.launches} launches</div>
                        </div>
                      </div>
                      <div className="mt-2 text-xs text-[var(--muted)]">{summarizeUserTopTools(item)}</div>
                    </article>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {apiKeyModalOpen ? (
        <div className="modal-backdrop" onClick={() => setApiKeyModalOpen(false)}>
          <div className="modal settings-admin-modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>API keys</h3>
                <p>Create scoped tokens for CLI and external integrations.</p>
              </div>
              <button className="ghost" type="button" onClick={() => setApiKeyModalOpen(false)}>
                Close
              </button>
            </div>
            <ApiKeyForm
              defaultEmail={user.email}
              onCreate={onCreateApiKey}
              status={apiKeyStatus}
              token={latestApiKey}
            />
          </div>
        </div>
      ) : null}

      {passwordResetTestModalOpen ? (
        <div className="modal-backdrop" onClick={() => setPasswordResetTestModalOpen(false)}>
          <div className="modal settings-admin-modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>Password reset test</h3>
                <p>Send a test password reset message without changing any account password.</p>
              </div>
              <button className="ghost" type="button" onClick={() => setPasswordResetTestModalOpen(false)}>
                Close
              </button>
            </div>
            <PasswordResetTestForm
              defaultEmail={user.email}
              onSend={onSendPasswordResetTestEmail}
              status={passwordResetTestStatus}
            />
          </div>
        </div>
      ) : null}

      {handoffModalOpen ? (
        <div className="modal-backdrop" onClick={() => setHandoffModalOpen(false)}>
          <div className="modal settings-handoff-modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>Entry handoff</h3>
                <p>Select notebook files to include in the export.</p>
              </div>
              <button className="ghost" type="button" onClick={() => setHandoffModalOpen(false)} disabled={handoffSubmitting}>
                Close
              </button>
            </div>
            <div className="settings-handoff-search">
              <input
                type="text"
                value={handoffSearch}
                onChange={(event) => setHandoffSearch(event.target.value)}
                placeholder="Filter by title, project, tag, or entry ID"
                disabled={handoffSubmitting}
              />
            </div>
            <div className="settings-handoff-toolbar">
              <span className="settings-handoff-count">
                {handoffSelectedEntryIds.length} selected / {visibleHandoffEntries.length} shown
              </span>
              <div className="settings-inline-actions">
                <button
                  className="ghost"
                  type="button"
                  onClick={() => {
                    const next = new Set(handoffSelectedEntryIds);
                    visibleHandoffEntries.forEach((entry) => next.add(entry.id));
                    setHandoffSelectedEntryIds(Array.from(next));
                  }}
                  disabled={handoffSubmitting || visibleHandoffEntries.length === 0 || allVisibleHandoffSelected}
                >
                  Select shown
                </button>
                <button
                  className="ghost"
                  type="button"
                  onClick={() => setHandoffSelectedEntryIds([])}
                  disabled={handoffSubmitting || handoffSelectedEntryIds.length === 0}
                >
                  Clear
                </button>
              </div>
            </div>
            <div className="settings-handoff-list">
              {visibleHandoffEntries.length === 0 ? (
                <div className="empty">No entries match this filter.</div>
              ) : (
                visibleHandoffEntries.map((entry) => {
                  const selected = selectedHandoffSet.has(entry.id);
                  return (
                    <label key={entry.id} className={`settings-handoff-row${selected ? " active" : ""}`}>
                      <input
                        type="checkbox"
                        checked={selected}
                        onChange={() =>
                          setHandoffSelectedEntryIds((prev) =>
                            prev.includes(entry.id) ? prev.filter((id) => id !== entry.id) : [...prev, entry.id]
                          )
                        }
                        disabled={handoffSubmitting}
                      />
                      <div className="settings-handoff-row-main">
                        <strong>{entry.title || `Entry #${entry.id}`}</strong>
                        <span>{`#${entry.id} • ${entry.project || "Unfiled"} • ${new Date(entry.updatedAt || entry.createdAt).toLocaleString()}`}</span>
                        <span>{`Tags: ${entry.tags?.length ? entry.tags.join(", ") : "None"}`}</span>
                      </div>
                    </label>
                  );
                })
              )}
            </div>
            <div className="settings-password-actions">
              <button className="ghost" type="button" onClick={() => setHandoffModalOpen(false)} disabled={handoffSubmitting}>
                Cancel
              </button>
              <button className="primary" type="button" onClick={() => void runHandoffGeneration()} disabled={handoffSubmitting || handoffSelectedEntryIds.length === 0}>
                {handoffSubmitting ? "Generating..." : "Generate handoff note"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {passwordModalOpen ? (
        <div className="modal-backdrop" onClick={() => (reloginCountdown === null ? setPasswordModalOpen(false) : undefined)}>
          <div className="modal settings-password-modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>Change password</h3>
                <p>
                  {reloginCountdown === null
                    ? "Enter your current password and choose a new one."
                    : "Password updated. You will be logged out to re-authenticate."}
                </p>
              </div>
              {reloginCountdown === null ? (
                <button
                  className="ghost"
                  type="button"
                  onClick={() => {
                    setPasswordModalOpen(false);
                    resetPasswordState();
                  }}
                >
                  Close
                </button>
              ) : null}
            </div>
            {reloginCountdown === null ? (
              <form
                className="settings-password-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (passwordSubmitting) return;
                  setPasswordStatus(null);
                  if (newPassword.length < 6) {
                    setPasswordStatus("New password must be at least 6 characters.");
                    return;
                  }
                  if (newPassword !== confirmPassword) {
                    setPasswordStatus("New password and confirmation do not match.");
                    return;
                  }
                  setPasswordSubmitting(true);
                  void onChangePassword({ currentPassword, newPassword })
                    .then(() => {
                      resetPasswordState();
                      setReloginCountdown(10);
                    })
                    .catch((error) => {
                      setPasswordStatus(error instanceof Error ? error.message : "Unable to update password.");
                    })
                    .finally(() => setPasswordSubmitting(false));
                }}
              >
                {[
                  {
                    value: currentPassword,
                    setValue: setCurrentPassword,
                    visible: showCurrentPassword,
                    setVisible: setShowCurrentPassword,
                    placeholder: "Current password"
                  },
                  {
                    value: newPassword,
                    setValue: setNewPassword,
                    visible: showNewPassword,
                    setVisible: setShowNewPassword,
                    placeholder: "New password"
                  },
                  {
                    value: confirmPassword,
                    setValue: setConfirmPassword,
                    visible: showConfirmPassword,
                    setVisible: setShowConfirmPassword,
                    placeholder: "Confirm new password"
                  }
                ].map((field) => (
                  <div key={field.placeholder} className="settings-password-input">
                    <input
                      type={field.visible ? "text" : "password"}
                      value={field.value}
                      onChange={(event) => field.setValue(event.target.value)}
                      placeholder={field.placeholder}
                      required
                    />
                    <button
                      className="ghost small settings-password-toggle"
                      type="button"
                      onClick={() => field.setVisible((prev) => !prev)}
                    >
                      {field.visible ? <EyeOff /> : <Eye />}
                    </button>
                  </div>
                ))}
                <div className="settings-password-actions">
                  <button className="primary" type="submit" disabled={passwordSubmitting}>
                    {passwordSubmitting ? "Updating..." : "Update password"}
                  </button>
                </div>
                {passwordStatus ? <p className="status">{passwordStatus}</p> : null}
              </form>
            ) : (
              <div className="settings-password-relogin">
                <p>{`Re-login in ${reloginCountdown}s.`}</p>
                <button className="primary" type="button" onClick={onLogout}>
                  Relogin now
                </button>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}
