type UpgradeSummaryCandidate = {
  key: string;
  line: string;
  priority: number;
};

function applyUpgradeTermCasing(input: string) {
  return input
    .replace(/\bui\b/gi, "UI")
    .replace(/\buniprot\b/gi, "UniProt")
    .replace(/\bseqviz\b/gi, "SeqViz")
    .replace(/\bbenchos\b/gi, "BenchOS")
    .replace(/\btailwind\b/gi, "Tailwind")
    .replace(/\bcalendar\/universe\b/gi, "Calendar and Universe")
    .replace(/\bhome\/registry\b/gi, "home and registry");
}

function ensureTerminalSentence(input: string) {
  const trimmed = input.trim();
  if (!trimmed) return "";
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

function joinWithAnd(parts: string[]) {
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return `${parts[0]} and ${parts[1]}`;
  return `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`;
}

function uniqueStrings(values: string[]) {
  return Array.from(new Set(values.filter(Boolean)));
}

function normalizeWorkspacePath(repoRelativePath: string) {
  return repoRelativePath.replace(/\\/g, "/").toLowerCase();
}

function normalizeForMatch(value: string) {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

function matchesAny(value: string, patterns: RegExp[]) {
  return patterns.some((pattern) => pattern.test(value));
}

function buildUpgradeSummaryCandidate(key: string, line: string, priority: number): UpgradeSummaryCandidate {
  return { key, line: ensureTerminalSentence(line), priority };
}

export function normalizeUpgradeLineSummary(raw: string) {
  const cleaned = raw
    .replace(/^\s*[-*]\s+/, "")
    .replace(/^uncommitted\s+work\s*:\s*/i, "")
    .replace(/^workspace\s+changes\s*:\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";
  const firstSentence = cleaned.split(/[.!?](?:\s|$)/)[0]?.trim() || cleaned;
  const casedSentence = applyUpgradeTermCasing(firstSentence).replace(/^[a-z]/, (match) => match.toUpperCase());
  return ensureTerminalSentence(casedSentence);
}

export function uniqueUpgradeLines(lines: string[]) {
  const seen = new Set<string>();
  const result: string[] = [];
  lines.forEach((line) => {
    const normalized = normalizeUpgradeLineSummary(line);
    const dedupeKey = normalized.toLowerCase();
    if (!normalized || seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    result.push(normalized);
  });
  return result;
}

function summarizeKnownCommitSubject(subjectLower: string) {
  if (subjectLower.includes("page shell") && subjectLower.includes("home") && subjectLower.includes("registry")) {
    return "Updated the page shell plus the home and registry UI.";
  }
  if (subjectLower.includes("attachments-only filter") && subjectLower.includes("seqviz")) {
    return "Added a registry attachments-only filter and synced SeqViz live updates.";
  }
  if (subjectLower.includes("linear hierarchy") && subjectLower.includes("registry")) {
    return "Added a linear registry hierarchy and split table and hierarchy browsing.";
  }
  if (subjectLower.includes("calendar/universe nav") || (subjectLower.includes("calendar") && subjectLower.includes("universe") && subjectLower.includes("nav"))) {
    return "Added first-class Calendar and Universe navigation and refreshed the calendar UI.";
  }
  if (subjectLower.includes("entries ui filters") && subjectLower.includes("uniprot")) {
    return "Updated entry filters and improved UniProt metadata saving.";
  }
  if (subjectLower.includes("editor-first protocol workflow") || (subjectLower.includes("templates") && subjectLower.includes("protocol workflow"))) {
    return "Reworked templates into an editor-first protocol workflow.";
  }
  if (subjectLower.includes("widget system")) {
    return "Added interactive widget support for templates.";
  }
  if (subjectLower.includes("auto-extract proteins") && subjectLower.includes("genbank")) {
    return "Auto-extracted encoded proteins from GenBank plasmid uploads.";
  }
  if (subjectLower.includes("encoded proteins")) {
    return "Added encoded proteins support.";
  }
  if (subjectLower.includes("pre/post cleavage") || subjectLower.includes("pre/post-cleavage")) {
    return "Added pre and post-cleavage MW and epsilon280 calculations.";
  }
  if (subjectLower.includes("genbank parsing") || subjectLower.includes("backbone classification")) {
    return "Fixed GenBank parsing and backbone classification.";
  }
  if (subjectLower === "benchos updates" || subjectLower.includes("checkpoint current labbook updates")) {
    return "BenchOS platform updates and maintenance.";
  }
  return "";
}

function convertLeadingVerbToPastTense(input: string) {
  const replacements: Array<[RegExp, string]> = [
    [/^add\b/i, "Added"],
    [/^update\b/i, "Updated"],
    [/^fix\b/i, "Fixed"],
    [/^improve\b/i, "Improved"],
    [/^rework\b/i, "Reworked"],
    [/^rebuild\b/i, "Rebuilt"],
    [/^unify\b/i, "Unified"],
    [/^sync\b/i, "Synced"],
    [/^initialize\b/i, "Initialized"],
    [/^auto-extract\b/i, "Auto-extracted"],
    [/^refresh\b/i, "Refreshed"]
  ];
  let output = input;
  replacements.forEach(([pattern, replacement]) => {
    output = output.replace(pattern, replacement);
  });
  return output
    .replace(/\band refresh\b/gi, "and refreshed")
    .replace(/\band rebuild\b/gi, "and rebuilt")
    .replace(/\band rework\b/gi, "and reworked")
    .replace(/\band sync\b/gi, "and synced")
    .replace(/\band update\b/gi, "and updated")
    .replace(/\band add\b/gi, "and added")
    .replace(/\band fix\b/gi, "and fixed");
}

export function summarizeCommitSubject(subject: string) {
  const cleaned = subject.trim().replace(/^(feat|fix|chore|docs|refactor|style|test):\s*/i, "");
  if (!cleaned) return "";
  const normalizedSubject = applyUpgradeTermCasing(cleaned);
  const subjectLower = normalizeForMatch(normalizedSubject);
  const knownSummary = summarizeKnownCommitSubject(subjectLower);
  if (knownSummary) return ensureTerminalSentence(knownSummary);
  const withPastTenseVerb = convertLeadingVerbToPastTense(normalizedSubject);
  return ensureTerminalSentence(withPastTenseVerb);
}

function summarizeUiAreas(paths: string[], diffTextLower: string) {
  const uiAreas: string[] = [];
  if (
    paths.some((item) =>
      matchesAny(item, [
        /^client\/src\/app\.tsx$/,
        /^client\/src\/styles\.css$/,
        /^client\/src\/components\/dashboardnav\.tsx$/,
        /^client\/src\/components\/sidebar\.tsx$/,
        /^client\/src\/features\/app-shell\//
      ])
    ) ||
    diffTextLower.includes("home-changelog") ||
    diffTextLower.includes("appshell")
  ) {
    uiAreas.push("navigation");
  }
  if (paths.some((item) => matchesAny(item, [/^client\/src\/features\/home\//, /^client\/src\/app\.tsx$/])) || diffTextLower.includes("home-view")) {
    uiAreas.push("home screen");
  }
  if (
    paths.some((item) =>
      matchesAny(item, [
        /^client\/src\/components\/registry\.tsx$/,
        /^client\/src\/components\/registryhierarchy\.ts$/,
        /^client\/src\/components\/sidebar\.tsx$/
      ])
    ) ||
    diffTextLower.includes("attachments-only filter")
  ) {
    uiAreas.push("registry");
  }
  if (
    paths.some((item) =>
      matchesAny(item, [/^client\/src\/components\/calendarnative\.tsx$/, /^client\/src\/components\/equipmentcalendar\.tsx$/])
    )
  ) {
    uiAreas.push("calendar");
  }
  if (paths.some((item) => matchesAny(item, [/^client\/src\/components\/authpanel\.tsx$/]))) {
    uiAreas.push("sign-in");
  }
  const uniqueAreas = uniqueStrings(uiAreas);
  if (uniqueAreas.length === 0) return null;
  return buildUpgradeSummaryCandidate("ui-surfaces", `Updated the ${joinWithAnd(uniqueAreas)} UI.`, 100);
}

export function summarizeWorkspaceChanges(repoRelativePaths: string[], diffText: string) {
  const normalizedPaths = uniqueStrings(repoRelativePaths.map(normalizeWorkspacePath));
  const diffTextLower = diffText.toLowerCase();
  const candidates = new Map<string, UpgradeSummaryCandidate>();
  const addCandidate = (candidate: UpgradeSummaryCandidate | null) => {
    if (!candidate) return;
    const existing = candidates.get(candidate.key);
    if (!existing || candidate.priority > existing.priority) {
      candidates.set(candidate.key, candidate);
    }
  };

  addCandidate(summarizeUiAreas(normalizedPaths, diffTextLower));

  const touchesUniverse = normalizedPaths.some((item) => matchesAny(item, [/^client\/src\/components\/universe\.tsx$/, /^server\/src\/index\.ts$/]));
  if (
    touchesUniverse &&
    (diffTextLower.includes("resolveproteindisplayname") ||
      diffTextLower.includes("pickpreferredproteinname") ||
      diffTextLower.includes("proteinname") ||
      diffTextLower.includes("entryname") ||
      diffTextLower.includes("uniprotkbid"))
  ) {
    addCandidate(
      buildUpgradeSummaryCandidate(
        "universe-naming",
        "Fixed Universe record naming and improved UniProt-derived labels.",
        95
      )
    );
  }

  if (
    touchesUniverse &&
    (diffTextLower.includes("preferredpdbid") ||
      diffTextLower.includes("alphafold") ||
      diffTextLower.includes("cryo-em") ||
      diffTextLower.includes("structures") ||
      diffTextLower.includes("oligomericstate"))
  ) {
    addCandidate(
      buildUpgradeSummaryCandidate(
        "universe-structures",
        "Added richer Universe structure summaries with preferred PDB and AlphaFold data.",
        92
      )
    );
  }

  if (
    touchesUniverse &&
    (diffTextLower.includes("pickpreferreddomainsource") ||
      diffTextLower.includes("issyntheticlengthsplitdomains") ||
      diffTextLower.includes("normalizedomainnameforcomparison"))
  ) {
    addCandidate(
      buildUpgradeSummaryCandidate(
        "universe-domains",
        "Improved Universe domain annotations by favoring curated UniProt domains over placeholder splits.",
        90
      )
    );
  }

  if (
    normalizedPaths.some((item) =>
      matchesAny(item, [
        /^client\/src\/components\/registryfields\.ts$/,
        /^client\/src\/types\.ts$/,
        /^server\/src\/db\.ts$/,
        /^server\/src\/encodedproteins\.ts$/,
        /^server\/src\/widgets\.ts$/,
        /^client\/src\/components\/widgetfactory\.ts$/,
        /^client\/src\/api\.ts$/
      ])
    )
  ) {
    addCandidate(
      buildUpgradeSummaryCandidate(
        "registry-data",
        "Expanded registry schemas, metadata fields, and supporting data handling.",
        80
      )
    );
  }

  if (
    diffTextLower.includes("normalizeuploadedoriginalname") ||
    diffTextLower.includes("buildstoreduploadfilename") ||
    diffTextLower.includes("getsafedownloadname") ||
    diffTextLower.includes("content-disposition") ||
    diffTextLower.includes("file_name") ||
    diffTextLower.includes("filename")
  ) {
    addCandidate(
      buildUpgradeSummaryCandidate(
        "attachments",
        "Improved attachment filename handling and safer upload and download flows.",
        78
      )
    );
  }

  const sorted = Array.from(candidates.values()).sort((left, right) => right.priority - left.priority);
  if (sorted.length > 0) {
    return sorted.slice(0, 4).map((item) => item.line);
  }
  if (normalizedPaths.some((item) => item.startsWith("client/src/"))) {
    return ["Updated the BenchOS client experience."];
  }
  if (normalizedPaths.some((item) => item.startsWith("server/src/"))) {
    return ["Updated backend workflows and data handling."];
  }
  return ["Summarized current BenchOS workspace updates."];
}
