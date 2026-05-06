import type { DashboardView } from "../../components/DashboardNav";

export const PAGE_USAGE_IDLE_TIMEOUT_MS = 60_000;

export type PageUsageActivityState = {
  bufferedActiveSeconds: number;
  activeSinceMs: number | null;
  lastActivityAtMs: number | null;
};

export const TRACKED_PAGE_VIEWS: DashboardView[] = [
  "home",
  "notebook",
  "sequence",
  "registry",
  "storage",
  "cryo",
  "templates",
  "calendar",
  "equipment-calendar",
  "universe",
  "tools",
  "chat",
  "skills",
  "help",
  "settings"
];

export function shouldTrackPageView(view: DashboardView) {
  return TRACKED_PAGE_VIEWS.includes(view);
}

export function createPageUsageSessionId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `page-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getTrackedActiveSeconds(state: PageUsageActivityState, nowMs: number) {
  if (!Number.isFinite(nowMs)) {
    return state.bufferedActiveSeconds;
  }
  if (state.activeSinceMs == null || state.lastActivityAtMs == null) {
    return state.bufferedActiveSeconds;
  }
  const activeUntilMs = Math.min(nowMs, state.lastActivityAtMs + PAGE_USAGE_IDLE_TIMEOUT_MS);
  const elapsedMs = Math.max(0, activeUntilMs - state.activeSinceMs);
  return state.bufferedActiveSeconds + elapsedMs / 1000;
}

export function isPageUsageSessionIdle(state: Pick<PageUsageActivityState, "activeSinceMs" | "lastActivityAtMs">, nowMs: number) {
  if (state.activeSinceMs == null || state.lastActivityAtMs == null) {
    return true;
  }
  return nowMs >= state.lastActivityAtMs + PAGE_USAGE_IDLE_TIMEOUT_MS;
}

export function formatPageUsageDuration(activeSeconds: number) {
  if (!Number.isFinite(activeSeconds) || activeSeconds <= 0) return "0m";
  const rounded = Math.round(activeSeconds);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }
  if (minutes > 0) {
    return `${minutes}m`;
  }
  return `${rounded}s`;
}
