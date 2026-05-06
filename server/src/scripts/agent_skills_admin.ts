import { getDb } from "../db.js";
import {
  getAgentSharedSkillsDir,
  listSkillShareRequests,
  markSkillShareRequestReviewed,
  syncSharedSkillsFromDisk,
  type AgentAuthUser
} from "../agentRuntime.js";

type Command = "list-pending" | "sync-shared" | "approve" | "reject";

type Flags = {
  note?: string;
  reviewerEmail?: string;
};

function parseArgs(argv: string[]) {
  const [commandRaw, ...rest] = argv;
  const command = (commandRaw ?? "") as Command;
  const flags: Flags = {};
  const positional: string[] = [];
  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index];
    if (token === "--note") {
      flags.note = rest[index + 1] ?? "";
      index += 1;
      continue;
    }
    if (token === "--reviewer-email") {
      flags.reviewerEmail = rest[index + 1] ?? "";
      index += 1;
      continue;
    }
    positional.push(token);
  }
  return { command, positional, flags };
}

function printUsage() {
  console.error(`BenchOS Skills Admin

Usage:
  tsx src/scripts/agent_skills_admin.ts list-pending [--reviewer-email you@example.com]
  tsx src/scripts/agent_skills_admin.ts sync-shared [--reviewer-email you@example.com]
  tsx src/scripts/agent_skills_admin.ts approve <requestId> [--note "..."] [--reviewer-email you@example.com]
  tsx src/scripts/agent_skills_admin.ts reject <requestId> [--note "..."] [--reviewer-email you@example.com]

Notes:
  - Shared skills must be edited manually in: ${getAgentSharedSkillsDir()}
  - Run sync-shared after manual edits so the DB/runtime catalog is updated.
  - approve only marks the request approved after the shared skill exists on disk and has been synced.
`);
}

async function resolveReviewer(db: Awaited<ReturnType<typeof getDb>>, reviewerEmail?: string): Promise<AgentAuthUser> {
  const normalizedEmail = (reviewerEmail ?? process.env.BENCHOS_SKILLS_REVIEWER_EMAIL ?? "").trim().toLowerCase();
  const row = normalizedEmail
    ? await db.get<{ id: number; email: string; name: string; role: "admin" | "user" }>(
        "SELECT id, email, name, role FROM users WHERE lower(email) = lower(?) LIMIT 1",
        normalizedEmail
      )
    : await db.get<{ id: number; email: string; name: string; role: "admin" | "user" }>(
        "SELECT id, email, name, role FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1"
      );
  if (!row || row.role !== "admin") {
    throw new Error("Could not resolve an admin reviewer. Pass --reviewer-email with an admin account.");
  }
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: "admin",
    scopes: []
  };
}

async function run() {
  const { command, positional, flags } = parseArgs(process.argv.slice(2));
  if (!command || !(command === "list-pending" || command === "sync-shared" || command === "approve" || command === "reject")) {
    printUsage();
    process.exitCode = 1;
    return;
  }

  const db = await getDb();
  const reviewer = await resolveReviewer(db, flags.reviewerEmail);

  if (command === "list-pending") {
    const requests = await listSkillShareRequests(db, reviewer);
    const pending = requests.filter((request) => request.status === "pending");
    console.log(JSON.stringify({ pending, count: pending.length }, null, 2));
    return;
  }

  if (command === "sync-shared") {
    const skills = await syncSharedSkillsFromDisk(db);
    console.log(
      JSON.stringify(
        {
          ok: true,
          sharedSkillsDir: getAgentSharedSkillsDir(),
          syncedCount: skills.length,
          skills: skills.map((skill) => ({ name: skill.name, relativePath: skill.relativePath, enabled: skill.effectiveEnabled }))
        },
        null,
        2
      )
    );
    return;
  }

  const requestId = Number.parseInt(positional[0] ?? "", 10);
  if (!Number.isFinite(requestId) || requestId <= 0) {
    throw new Error("A valid requestId is required.");
  }

  if (command === "approve") {
    const skills = await syncSharedSkillsFromDisk(db);
    const requests = await listSkillShareRequests(db, reviewer);
    const target = requests.find((request) => request.id === requestId);
    if (!target) {
      throw new Error(`Share request ${requestId} not found.`);
    }
    const sharedExists = skills.some((skill) => skill.name === target.skillName || skill.relativePath === target.relativePath);
    if (!sharedExists) {
      throw new Error(
        `Shared skill for request ${requestId} is not present on disk. Copy/update it manually under ${getAgentSharedSkillsDir()} and rerun sync-shared.`
      );
    }
    const reviewed = await markSkillShareRequestReviewed(db, reviewer, requestId, "approved", flags.note);
    console.log(JSON.stringify({ ok: true, request: reviewed }, null, 2));
    return;
  }

  if (command === "reject") {
    const reviewed = await markSkillShareRequestReviewed(db, reviewer, requestId, "rejected", flags.note);
    console.log(JSON.stringify({ ok: true, request: reviewed }, null, 2));
  }
}

run().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
