export const PAGE_USAGE_PAGES = [
  "home",
  "notebook",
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
] as const;

export type PageUsagePage = (typeof PAGE_USAGE_PAGES)[number];

export const PAGE_USAGE_PAGE_LABELS: Record<PageUsagePage, string> = {
  home: "Home",
  notebook: "Notebook",
  registry: "Registry",
  storage: "Storage",
  cryo: "Cryo Tracker",
  templates: "Templates",
  calendar: "Lab Calendar",
  "equipment-calendar": "Equipment Calendar",
  universe: "Universe",
  tools: "Tools",
  chat: "Chat",
  skills: "Skills",
  help: "Help",
  settings: "Settings"
};

export type PageUsageSegmentRow = {
  userId: number;
  userName: string;
  userEmail: string;
  page: PageUsagePage;
  sessionId: string;
  activeSeconds: number;
  segmentStartedAt: string;
  segmentEndedAt: string;
};

export type PageUsagePageSummary = {
  page: PageUsagePage;
  label: string;
  visits: number;
  activeSeconds: number;
  userCount: number;
  averageActiveSecondsPerVisit: number;
};

export type PageUsageUserPageSummary = {
  page: PageUsagePage;
  label: string;
  visits: number;
  activeSeconds: number;
};

export type PageUsageUserSummary = {
  userId: number;
  userName: string;
  userEmail: string;
  visits: number;
  activeSeconds: number;
  pages: PageUsageUserPageSummary[];
};

export type PageUsageSummary = {
  generatedAt: string;
  days: number;
  totals: {
    visits: number;
    activeSeconds: number;
    userCount: number;
  };
  pages: PageUsagePageSummary[];
  users: PageUsageUserSummary[];
};

function roundAverage(total: number, count: number) {
  if (count <= 0) return 0;
  return Math.round((total / count) * 10) / 10;
}

export function summarizePageUsage(rows: PageUsageSegmentRow[], days: number): PageUsageSummary {
  const pageAccumulators = new Map<
    PageUsagePage,
    { activeSeconds: number; sessionKeys: Set<string>; userIds: Set<number> }
  >(
    PAGE_USAGE_PAGES.map((page) => [
      page,
      { activeSeconds: 0, sessionKeys: new Set<string>(), userIds: new Set<number>() }
    ])
  );
  const userAccumulators = new Map<
    number,
    {
      userName: string;
      userEmail: string;
      activeSeconds: number;
      sessionKeys: Set<string>;
      pages: Map<PageUsagePage, { activeSeconds: number; sessionKeys: Set<string> }>;
    }
  >();

  rows.forEach((row) => {
    const sessionKey = `${row.userId}:${row.page}:${row.sessionId}`;
    const pageAccumulator = pageAccumulators.get(row.page);
    if (pageAccumulator) {
      pageAccumulator.activeSeconds += row.activeSeconds;
      pageAccumulator.sessionKeys.add(sessionKey);
      pageAccumulator.userIds.add(row.userId);
    }

    const userAccumulator = userAccumulators.get(row.userId) ?? {
      userName: row.userName,
      userEmail: row.userEmail,
      activeSeconds: 0,
      sessionKeys: new Set<string>(),
      pages: new Map<PageUsagePage, { activeSeconds: number; sessionKeys: Set<string> }>()
    };
    userAccumulator.activeSeconds += row.activeSeconds;
    userAccumulator.sessionKeys.add(sessionKey);
    const userPage = userAccumulator.pages.get(row.page) ?? { activeSeconds: 0, sessionKeys: new Set<string>() };
    userPage.activeSeconds += row.activeSeconds;
    userPage.sessionKeys.add(sessionKey);
    userAccumulator.pages.set(row.page, userPage);
    userAccumulators.set(row.userId, userAccumulator);
  });

  const pages = PAGE_USAGE_PAGES.map((page) => {
    const item = pageAccumulators.get(page);
    const visits = item?.sessionKeys.size ?? 0;
    const activeSeconds = item?.activeSeconds ?? 0;
    const userCount = item?.userIds.size ?? 0;
    return {
      page,
      label: PAGE_USAGE_PAGE_LABELS[page],
      visits,
      activeSeconds,
      userCount,
      averageActiveSecondsPerVisit: roundAverage(activeSeconds, visits)
    };
  }).sort(
    (left, right) =>
      right.activeSeconds - left.activeSeconds ||
      right.visits - left.visits ||
      left.label.localeCompare(right.label)
  );

  const users = Array.from(userAccumulators.entries())
    .map(([userId, item]) => ({
      userId,
      userName: item.userName,
      userEmail: item.userEmail,
      visits: item.sessionKeys.size,
      activeSeconds: item.activeSeconds,
      pages: Array.from(item.pages.entries())
        .map(([page, pageItem]) => ({
          page,
          label: PAGE_USAGE_PAGE_LABELS[page],
          visits: pageItem.sessionKeys.size,
          activeSeconds: pageItem.activeSeconds
        }))
        .sort(
          (left, right) =>
            right.activeSeconds - left.activeSeconds ||
            right.visits - left.visits ||
            left.label.localeCompare(right.label)
        )
    }))
    .sort(
      (left, right) =>
        right.activeSeconds - left.activeSeconds ||
        right.visits - left.visits ||
        left.userName.localeCompare(right.userName)
    );

  return {
    generatedAt: new Date().toISOString(),
    days,
    totals: {
      visits: pages.reduce((sum, item) => sum + item.visits, 0),
      activeSeconds: pages.reduce((sum, item) => sum + item.activeSeconds, 0),
      userCount: users.length
    },
    pages,
    users
  };
}
