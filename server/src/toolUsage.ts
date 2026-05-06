export type ToolUsageEventRow = {
  userId: number;
  userName: string;
  userEmail: string;
  toolId: string;
  launchedAt: string;
};

export type ToolUsageToolSummary = {
  toolId: string;
  launches: number;
  userCount: number;
};

export type ToolUsageUserToolSummary = {
  toolId: string;
  launches: number;
};

export type ToolUsageUserSummary = {
  userId: number;
  userName: string;
  userEmail: string;
  launches: number;
  tools: ToolUsageUserToolSummary[];
};

export type ToolUsageSummary = {
  generatedAt: string;
  days: number;
  totals: {
    launches: number;
    userCount: number;
    toolCount: number;
  };
  tools: ToolUsageToolSummary[];
  users: ToolUsageUserSummary[];
};

export function summarizeToolUsage(rows: ToolUsageEventRow[], days: number): ToolUsageSummary {
  const toolAccumulators = new Map<string, { launches: number; userIds: Set<number> }>();
  const userAccumulators = new Map<
    number,
    {
      userName: string;
      userEmail: string;
      launches: number;
      tools: Map<string, number>;
    }
  >();

  rows.forEach((row) => {
    const tool = toolAccumulators.get(row.toolId) ?? { launches: 0, userIds: new Set<number>() };
    tool.launches += 1;
    tool.userIds.add(row.userId);
    toolAccumulators.set(row.toolId, tool);

    const user = userAccumulators.get(row.userId) ?? {
      userName: row.userName,
      userEmail: row.userEmail,
      launches: 0,
      tools: new Map<string, number>()
    };
    user.launches += 1;
    user.tools.set(row.toolId, (user.tools.get(row.toolId) ?? 0) + 1);
    userAccumulators.set(row.userId, user);
  });

  const tools = Array.from(toolAccumulators.entries())
    .map(([toolId, item]) => ({
      toolId,
      launches: item.launches,
      userCount: item.userIds.size
    }))
    .sort((left, right) => right.launches - left.launches || left.toolId.localeCompare(right.toolId));

  const users = Array.from(userAccumulators.entries())
    .map(([userId, item]) => ({
      userId,
      userName: item.userName,
      userEmail: item.userEmail,
      launches: item.launches,
      tools: Array.from(item.tools.entries())
        .map(([toolId, launches]) => ({ toolId, launches }))
        .sort((left, right) => right.launches - left.launches || left.toolId.localeCompare(right.toolId))
    }))
    .sort((left, right) => right.launches - left.launches || left.userName.localeCompare(right.userName));

  return {
    generatedAt: new Date().toISOString(),
    days,
    totals: {
      launches: rows.length,
      userCount: users.length,
      toolCount: tools.length
    },
    tools,
    users
  };
}
