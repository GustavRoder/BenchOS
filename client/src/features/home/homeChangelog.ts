import type { HomeUpgrade } from "../../api";

export function msUntilNextLocalHour(now: Date = new Date()) {
  const next = new Date(now);
  next.setMinutes(60, 0, 0);
  return Math.max(60_000, next.getTime() - now.getTime() + 500);
}

export function normalizeHomeUpgradeLine(raw: string) {
  const cleaned = raw
    .replace(/^\s*[-*]\s+/, "")
    .replace(/^uncommitted\s+work\s*:\s*/i, "")
    .replace(/^workspace\s+changes\s*:\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";
  const firstSentence = cleaned.split(/[.!?](?:\s|$)/)[0]?.trim() || cleaned;
  return /[.!?]$/.test(firstSentence) ? firstSentence : `${firstSentence}.`;
}

export function normalizeHomeUpgradeItems(items: HomeUpgrade[]): HomeUpgrade[] {
  return items.map((item) => {
    const normalizedBullets = (item.bullets ?? [])
      .map((line) => normalizeHomeUpgradeLine(line))
      .filter(Boolean);
    const normalizedDetail = normalizeHomeUpgradeLine(item.detail);
    return {
      ...item,
      title: item.title.replace(/^uncommitted\s+work\s*:\s*/i, "").trim(),
      detail: normalizedDetail,
      bullets: normalizedBullets.length > 0 ? normalizedBullets : (normalizedDetail ? [normalizedDetail] : [])
    };
  });
}

export function formatHomeChangelogRefreshLabel(refreshedAt: string | null) {
  if (!refreshedAt) return "Last refreshed just now";
  const parsed = new Date(refreshedAt);
  if (Number.isNaN(parsed.getTime())) return "Last refreshed just now";
  const timestamp = parsed.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });
  return `Last refreshed ${timestamp}`;
}
