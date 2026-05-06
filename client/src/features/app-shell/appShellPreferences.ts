import { DASHBOARD_LINKS, type DashboardView } from "../../components/DashboardNav";
import { DEFAULT_DATE_FORMAT, parseStoredDateFormat, type DateFormatPreference } from "../../utils/dateFormatting";
import {
  DEFAULT_NOTEBOOK_DIVIDER_VARIANT,
  parseStoredNotebookDividerVariant,
  type NotebookDividerVariant
} from "../notebook/notebookDividerPreferences";

export type NavPosition = "left" | "right" | "bottom";

export const DEFAULT_NAV_ORDER: DashboardView[] = DASHBOARD_LINKS.map((link) => link.id);
export const DEFAULT_NAV_POSITION: NavPosition = "left";
export const DEFAULT_CONTEXT_SIDEBAR_WIDTH = 300;
export const MIN_CONTEXT_SIDEBAR_WIDTH = 200;
export const MAX_CONTEXT_SIDEBAR_WIDTH = 560;

type AppShellStorageKeys = {
  navOrder: string;
  navPosition: string;
  contextSidebarWidth: string;
  dateFormat: string;
  notebookDividerDefault: string;
};

export function getAppShellStorageKeys(userId: number | null | undefined): AppShellStorageKeys {
  const scope = userId != null ? `user:${userId}` : "anon";
  return {
    navOrder: `labbook.navOrder:${scope}`,
    navPosition: `labbook.navPosition:${scope}`,
    contextSidebarWidth: `labbook.contextSidebarWidth:${scope}`,
    dateFormat: `labbook.dateFormat:${scope}`,
    notebookDividerDefault: `labbook.notebookDividerDefault:${scope}`
  };
}

export function parseStoredNavOrder(raw: string | null, fallback: DashboardView[]): DashboardView[] {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return fallback;
    const known = new Set<DashboardView>(fallback);
    const ordered = parsed.filter((value): value is DashboardView => typeof value === "string" && known.has(value as DashboardView));
    const deduped = Array.from(new Set(ordered));
    const missing = fallback.filter((id) => !deduped.includes(id));
    return [...deduped, ...missing];
  } catch {
    return fallback;
  }
}

export function parseStoredDashboardView(raw: string | null): DashboardView | null {
  if (!raw) return null;
  if (raw === "reports") return "settings";
  if (raw === "templates") return "notebook";
  if (
    raw === "home" ||
    raw === "notebook" ||
    raw === "sequence" ||
    raw === "registry" ||
    raw === "storage" ||
    raw === "cryo" ||
    raw === "templates" ||
    raw === "calendar" ||
    raw === "equipment-calendar" ||
    raw === "universe" ||
    raw === "tools" ||
    raw === "chat" ||
    raw === "skills" ||
    raw === "help" ||
    raw === "settings"
  ) {
    return raw;
  }
  return null;
}

export function parseStoredNavPosition(raw: string | null): NavPosition {
  if (raw === "left" || raw === "right" || raw === "bottom") return raw;
  return DEFAULT_NAV_POSITION;
}

export { DEFAULT_DATE_FORMAT, parseStoredDateFormat };
export type { DateFormatPreference };
export { DEFAULT_NOTEBOOK_DIVIDER_VARIANT, parseStoredNotebookDividerVariant };
export type { NotebookDividerVariant };

export function clampNumber(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function parseStoredContextSidebarWidth(raw: string | null): number {
  if (!raw) return DEFAULT_CONTEXT_SIDEBAR_WIDTH;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return DEFAULT_CONTEXT_SIDEBAR_WIDTH;
  return clampNumber(parsed, MIN_CONTEXT_SIDEBAR_WIDTH, MAX_CONTEXT_SIDEBAR_WIDTH);
}
