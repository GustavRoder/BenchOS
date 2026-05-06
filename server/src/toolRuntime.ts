import crypto from "node:crypto";
import path from "node:path";

import type { Database } from "sqlite";
import { z } from "zod";

import {
  createWorkspaceDirectory,
  deleteWorkspacePath,
  installCapabilityPackForUser,
  listSkillCatalogForUser,
  readWorkspaceBinaryFile,
  submitExecJob,
  writeWorkspaceBinaryFile,
  type AgentAuthUser,
  type AgentExecJobSummary,
} from "./agentRuntime.js";

const TOOL_WORKSPACE_ROOT = ".benchos-tools";
const GRAFIX_RUNTIME_SCRIPT =
  "/opt/benchos/shared-skills/benchos-grafix-simulator/scripts/grafix_simulator_cli.py";
const AKTA_RUNTIME_SCRIPT =
  "/opt/benchos/shared-skills/benchos-akta-chromatogram/scripts/render_akta_chromatogram.py";
const PRIMER_DESIGNER_RUNTIME_SCRIPT =
  "/opt/benchos/shared-skills/benchos-primer-designer/scripts/primer_designer_cli.py";
const PROTPARAM_RUNTIME_SCRIPT =
  "/opt/benchos/shared-skills/benchos-protparam/scripts/protparam_cli.py";

const CHROMATOGRAM_EXTRACT_OPTIONS = ["none", "csv", "xlsx", "both"] as const;
const CHROMATOGRAM_PLOT_FORMATS = [
  "none",
  "svg",
  "svgz",
  "tif",
  "tiff",
  "jpg",
  "jpeg",
  "png",
  "ps",
  "eps",
  "raw",
  "rgba",
  "pdf",
  "pgf",
] as const;
const GRAFIX_ROTOR_IDS = [
  "sw60-ti",
  "sw55-ti",
  "sw41-ti",
  "sw40-ti",
  "tls-55",
] as const;

export const grafixToolRequestSchema = z
  .object({
    molecularWeightsKDa: z.array(z.number().positive().finite()).min(1).max(12),
    rotorId: z.enum(GRAFIX_ROTOR_IDS),
    rotorSpeedRpm: z.number().int().positive().max(100_000),
    runTimeHours: z.number().positive().max(168),
    gradientStartPercent: z.number().positive().max(80),
    gradientEndPercent: z.number().positive().max(100),
    gradientLengthCm: z.number().positive().max(100),
  })
  .superRefine((value, ctx) => {
    if (value.gradientEndPercent <= value.gradientStartPercent) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["gradientEndPercent"],
        message:
          "Gradient end percent must be greater than gradient start percent.",
      });
    }
  });

export type GraFixToolRequest = z.infer<typeof grafixToolRequestSchema>;

export const primerDesignerToolRequestSchema = z
  .object({
    inputType: z.enum(["accession", "sequence"]),
    sourceText: z.string().trim().min(1).max(200_000),
    geneName: z.string().trim().max(120).optional(),
    indexNumber: z.number().int().positive().max(9_999_999),
    initials: z.string().trim().regex(/^[A-Za-z]{2,4}$/, "Initials must be 2-4 letters."),
    generateFragments: z.boolean().default(false),
  })
  .superRefine((value, ctx) => {
    if (value.inputType === "sequence" && !value.geneName?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["geneName"],
        message: "Gene name is required for raw sequence input.",
      });
    }
  });

export type PrimerDesignerToolRequest = z.infer<typeof primerDesignerToolRequestSchema>;

export const proteinParametersToolRequestSchema = z.object({
  sequence: z.string().trim().min(1).max(200_000),
  includePurification: z.boolean().default(true),
});

export type ProteinParametersToolRequest = z.infer<
  typeof proteinParametersToolRequestSchema
>;

export const chromatogramToolRequestSchema = z
  .object({
    extract: z.enum(CHROMATOGRAM_EXTRACT_OPTIONS).default("csv"),
    plotFormat: z.enum(CHROMATOGRAM_PLOT_FORMATS).default("png"),
    dpi: z.number().int().min(72).max(600).default(180),
    xmin: z.number().finite().optional(),
    xmax: z.number().finite().optional(),
    inject: z.number().int().min(0).optional(),
    reduce: z.number().int().min(1).max(10_000).optional(),
    autozero: z.boolean().default(false),
    palette: z.enum(["benchos", "soft", "mono"]).default("benchos"),
    lineWidth: z.number().positive().max(8).default(1.5),
    fontScale: z.number().positive().min(0.75).max(1.5).default(1),
    selectedTracks: z.array(z.string().trim().min(1).max(128)).max(24).default([]),
    par1: z.string().trim().min(1).max(32).default("Cond"),
    par2: z.string().trim().min(1).max(32).optional(),
    showPoints: z.boolean().default(false),
    noFractions: z.boolean().default(false),
  })
  .superRefine((value, ctx) => {
    if (value.xmin != null && value.xmax != null && value.xmax <= value.xmin) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["xmax"],
        message: "xmax must be greater than xmin.",
      });
    }
  });

export type ChromatogramToolRequest = z.infer<
  typeof chromatogramToolRequestSchema
>;

type GraFixExecResult = {
  inputs: {
    molecularWeightsKDa: number[];
    rotorId: (typeof GRAFIX_ROTOR_IDS)[number];
    rotorLabel: string;
    rotorSpeedRpm: number;
    runTimeHours: number;
    gradientStartPercent: number;
    gradientEndPercent: number;
    gradientLengthCm: number;
    densitySampleCount: number;
  };
  rotor: {
    id: (typeof GRAFIX_ROTOR_IDS)[number];
    label: string;
    description: string;
    min_radius_cm: number;
    max_radius_cm: number;
    max_rpm: number;
  };
  finalDistancesCm: Array<{
    molecularWeightKDa: number;
    finalDistanceCm: number;
  }>;
  notes: string[];
  plotPath: string | null;
  plotMimeType: string | null;
  resultPath: string | null;
};

type ChromatogramExecResult = {
  sourceFile: string;
  resolvedSourceFile?: string;
  outputDir: string;
  manifestPath: string;
  warnings?: string[];
  availableTracks: Array<{
    id: string;
    kind: string;
    unit?: string | null;
  }>;
  defaultPrimaryTrackIds: string[];
  defaultSecondaryTrackId?: string | null;
  defaultTertiaryTrackId?: string | null;
  outputs: Array<{
    path: string;
    name: string;
    sizeBytes: number;
    mimeType: string;
    kind: string;
  }>;
};

type ToolPreview = {
  fileName: string;
  mimeType: string;
  dataUrl: string;
};

export type GraFixToolResult = GraFixExecResult & {
  mode: "api";
  plotPreview: ToolPreview | null;
};

export type ChromatogramToolResult = ChromatogramExecResult & {
  mode: "api";
  options: ChromatogramToolRequest;
  plotPreview: ToolPreview | null;
};

type PrimerDesignerExecResult = {
  input: {
    inputType: "accession" | "sequence";
    indexNumber: number;
    initials: string;
    generateFragments: boolean;
  };
  source: {
    kind: "accession" | "sequence";
    accession?: string | null;
    geneName: string;
    recordName?: string | null;
    description?: string;
    sequenceLengthBp: number;
  };
  restrictionSites: Array<{
    enzyme: string;
    present: boolean;
  }>;
  primerSets: {
    lic: PrimerDesignerPrimerRow[];
    sequencing: PrimerDesignerPrimerRow[];
    gibson: PrimerDesignerPrimerRow[];
  };
  summary: {
    totalPrimers: number;
    licPrimerCount: number;
    sequencingPrimerCount: number;
    gibsonPrimerCount: number;
    fragmentCount: number;
  };
  warnings?: string[];
  notes: string[];
  tsvContent: string;
  tsvPath: string | null;
  resultPath: string | null;
};

type ProteinParametersExecResult = {
  sequence_length: number;
  molecular_weight_da: number;
  isoelectric_point: number;
  extinction_coefficient: number;
  extinction_coefficient_reduced: number;
  absorbance_0_1_percent: number;
  absorbance_0_1_percent_reduced: number;
  detected_tags: string[];
  purification?: {
    affinity_column: string | null;
    ion_exchange: string;
    concentrator_mwco: string;
    size_exclusion_column: string;
    notes: string[];
  };
};

export type PrimerDesignerPrimerRow = {
  name: string;
  sequence: string;
  primerType: string;
  direction: string;
  index: number;
  length: number;
  tm: number;
  gcPercent: number;
  coreSequence?: string;
  tailSequence?: string;
  sequencingNumber?: number;
  fragmentNumber?: number;
};

export type PrimerDesignerToolResult = PrimerDesignerExecResult & {
  mode: "api";
};

export type ProteinParametersToolResult = ProteinParametersExecResult & {
  mode: "api";
  input: {
    includePurification: boolean;
  };
};

type ResolvedPrimerDesignerAccession = {
  accession: string;
  geneName: string;
  sequence: string;
  recordName: string | null;
  description: string;
};

export type ChromatogramToolInspectionResult = {
  mode: "api";
  sourceFile: string;
  resolvedSourceFile?: string;
  warnings?: string[];
  availableTracks: Array<{
    id: string;
    kind: string;
    unit?: string | null;
  }>;
  defaultPrimaryTrackIds: string[];
  defaultSecondaryTrackId?: string | null;
  defaultTertiaryTrackId?: string | null;
};

function parseBooleanFormValue(value: unknown) {
  if (typeof value === "boolean") return value;
  if (typeof value !== "string") return false;
  const normalized = value.trim().toLowerCase();
  return (
    normalized === "true" ||
    normalized === "1" ||
    normalized === "yes" ||
    normalized === "on"
  );
}

function parseOptionalNumber(value: unknown) {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : undefined;
  }
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function parseStringArray(value: unknown) {
  if (Array.isArray(value)) {
    return value.flatMap((entry) =>
      typeof entry === "string" && entry.trim() ? [entry.trim()] : [],
    );
  }
  if (typeof value === "string" && value.trim()) {
    return [value.trim()];
  }
  return [];
}

function sanitizeWorkspaceFileName(fileName: string, fallback = "upload.bin") {
  const ext =
    path.extname(fileName || "").toLowerCase() ||
    path.extname(fallback).toLowerCase() ||
    ".bin";
  const base = path
    .basename(fileName || fallback, path.extname(fileName || fallback))
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const safeBase = base || "upload";
  return `${safeBase}${ext}`;
}

function buildToolRunRoot(toolId: string) {
  return `${TOOL_WORKSPACE_ROOT}/${toolId}-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
}

function joinWorkspacePath(...parts: string[]) {
  return parts
    .filter(Boolean)
    .map((part, index) => {
      if (index === 0) return part.replace(/\/+$/g, "");
      return part.replace(/^\/+|\/+$/g, "");
    })
    .filter(Boolean)
    .join("/");
}

function parseExecJobJson<T>(job: AgentExecJobSummary, fallback: string): T {
  if (job.status !== "succeeded" || job.exitCode !== 0) {
    throw new Error(job.error || job.stderr || job.stdout || fallback);
  }
  const raw = job.stdout.trim();
  if (!raw) {
    throw new Error(fallback);
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new Error("Tool returned invalid JSON.");
  }
}

function toPreview(
  buffer: Buffer,
  fileName: string,
  mimeType: string,
): ToolPreview {
  return {
    fileName,
    mimeType,
    dataUrl: `data:${mimeType};base64,${buffer.toString("base64")}`,
  };
}

function pickChromatogramPreview(
  outputs: ChromatogramExecResult["outputs"],
): ChromatogramExecResult["outputs"][number] | null {
  return (
    outputs.find(
      (output) =>
        output.kind === "plot" && output.mimeType.startsWith("image/"),
    ) ?? null
  );
}

function parseNcbiCdsFasta(
  fastaText: string,
  accession: string,
): ResolvedPrimerDesignerAccession {
  const trimmed = fastaText.trim();
  if (!trimmed.startsWith(">")) {
    throw new Error(`BenchOS received an invalid NCBI CDS response for accession "${accession}".`);
  }
  const lines = trimmed.split(/\r?\n/);
  const header = (lines.shift() ?? "").trim();
  const sequence = lines.join("").replace(/\s+/g, "").toUpperCase();
  if (!sequence || !/^[ACGTN]+$/.test(sequence)) {
    throw new Error(`BenchOS could not extract a valid CDS sequence for accession "${accession}".`);
  }

  const geneMatch = header.match(/\[gene=([^\]]+)\]/i);
  const proteinMatch = header.match(/\[protein=([^\]]+)\]/i);
  const recordMatch = header.match(/^>\S+/);
  return {
    accession,
    geneName:
      geneMatch?.[1]?.trim() ||
      proteinMatch?.[1]?.trim() ||
      accession,
    sequence,
    recordName: recordMatch ? recordMatch[0].slice(1).trim() : accession,
    description: proteinMatch?.[1]?.trim() || "",
  };
}

async function resolvePrimerDesignerAccession(
  accession: string,
): Promise<ResolvedPrimerDesignerAccession> {
  const url = new URL("https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi");
  url.searchParams.set("db", "nucleotide");
  url.searchParams.set("id", accession);
  url.searchParams.set("rettype", "fasta_cds_na");
  url.searchParams.set("retmode", "text");

  const response = await fetch(url, {
    headers: {
      "user-agent": "BenchOS-PrimerDesigner/1.0",
    },
  });
  if (!response.ok) {
    throw new Error(
      `BenchOS could not fetch accession "${accession}" from NCBI (HTTP ${response.status}).`,
    );
  }
  const fastaText = await response.text();
  return parseNcbiCdsFasta(fastaText, accession);
}

export function parseChromatogramToolForm(
  body: Record<string, unknown>,
): ChromatogramToolRequest {
  return chromatogramToolRequestSchema.parse({
    extract: typeof body.extract === "string" ? body.extract : undefined,
    plotFormat:
      typeof body.plotFormat === "string" ? body.plotFormat : undefined,
    dpi: parseOptionalNumber(body.dpi),
    xmin: parseOptionalNumber(body.xmin),
    xmax: parseOptionalNumber(body.xmax),
    inject: parseOptionalNumber(body.inject),
    reduce: parseOptionalNumber(body.reduce),
    autozero: parseBooleanFormValue(body.autozero),
    palette: typeof body.palette === "string" ? body.palette : undefined,
    lineWidth: parseOptionalNumber(body.lineWidth),
    fontScale: parseOptionalNumber(body.fontScale),
    selectedTracks: parseStringArray(body.selectedTracks),
    par1: typeof body.par1 === "string" ? body.par1 : undefined,
    par2:
      typeof body.par2 === "string" && body.par2.trim() ? body.par2 : undefined,
    showPoints: parseBooleanFormValue(body.showPoints),
    noFractions: parseBooleanFormValue(body.noFractions),
  });
}

export function parsePrimerDesignerToolBody(
  body: Record<string, unknown>,
): PrimerDesignerToolRequest {
  return primerDesignerToolRequestSchema.parse({
    inputType: typeof body.inputType === "string" ? body.inputType : undefined,
    sourceText: typeof body.sourceText === "string" ? body.sourceText : undefined,
    geneName:
      typeof body.geneName === "string" && body.geneName.trim()
        ? body.geneName
        : undefined,
    indexNumber: parseOptionalNumber(body.indexNumber),
    initials: typeof body.initials === "string" ? body.initials.toUpperCase() : undefined,
    generateFragments: parseBooleanFormValue(body.generateFragments),
  });
}

export async function inspectChromatogramTool(
  db: Database,
  user: AgentAuthUser,
  file: { originalName: string; content: Buffer },
): Promise<ChromatogramToolInspectionResult> {
  const normalizedFileName = sanitizeWorkspaceFileName(
    file.originalName,
    "chromatogram.res",
  );
  const ext = path.extname(normalizedFileName).toLowerCase();
  if (ext !== ".res" && ext !== ".zip") {
    throw new Error("Chromatogram uploads must be .res or .zip files.");
  }

  await listSkillCatalogForUser(db, user);
  await installCapabilityPackForUser(db, user, "akta-chromatogram");
  const runRoot = buildToolRunRoot("chromatogram-inspect");
  createWorkspaceDirectory(user, runRoot);

  try {
    const inputPath = joinWorkspacePath(runRoot, "input", normalizedFileName);
    writeWorkspaceBinaryFile(user, inputPath, file.content);
    const job = await submitExecJob(db, user, {
      capabilityName: "akta-chromatogram",
      workingDirectory: runRoot,
      timeoutMs: 120_000,
      argv: [
        AKTA_RUNTIME_SCRIPT,
        "--input",
        joinWorkspacePath("input", normalizedFileName),
        "--output-dir",
        "output",
        "--extract",
        "none",
        "--plot-format",
        "none",
        "--inspect-only",
      ],
    });
    const result = parseExecJobJson<ChromatogramExecResult>(
      job,
      "Chromatogram inspection did not return a result.",
    );
    return {
      mode: "api",
      sourceFile: result.sourceFile,
      resolvedSourceFile: result.resolvedSourceFile,
      warnings: result.warnings,
      availableTracks: result.availableTracks,
      defaultPrimaryTrackIds: result.defaultPrimaryTrackIds,
      defaultSecondaryTrackId: result.defaultSecondaryTrackId,
      defaultTertiaryTrackId: result.defaultTertiaryTrackId,
    };
  } finally {
    try {
      deleteWorkspacePath(user, runRoot);
    } catch {
      // Best-effort cleanup for temporary tool workspaces.
    }
  }
}

export async function runGraFixTool(
  db: Database,
  user: AgentAuthUser,
  input: GraFixToolRequest,
): Promise<GraFixToolResult> {
  await listSkillCatalogForUser(db, user);
  await installCapabilityPackForUser(db, user, "python-basic");
  const runRoot = buildToolRunRoot("grafix");
  createWorkspaceDirectory(user, runRoot);

  try {
    const argv = [
      GRAFIX_RUNTIME_SCRIPT,
      "--output-dir",
      "output",
      "--rotor",
      input.rotorId,
      "--rotor-speed",
      String(input.rotorSpeedRpm),
      "--run-time-hours",
      String(input.runTimeHours),
      "--gradient-start-percent",
      String(input.gradientStartPercent),
      "--gradient-end-percent",
      String(input.gradientEndPercent),
      "--gradient-length-cm",
      String(input.gradientLengthCm),
      "--plot-format",
      "png",
      "--json",
      ...input.molecularWeightsKDa.flatMap((mw) => ["--mw-kda", String(mw)]),
    ];
    const job = await submitExecJob(db, user, {
      capabilityName: "python-basic",
      workingDirectory: runRoot,
      timeoutMs: 60_000,
      argv,
    });
    const result = parseExecJobJson<GraFixExecResult>(
      job,
      "GraFix simulation did not return a result.",
    );
    const plotPreview =
      result.plotPath && result.plotMimeType
        ? toPreview(
            readWorkspaceBinaryFile(
              user,
              joinWorkspacePath(runRoot, result.plotPath),
            ).content,
            path.basename(result.plotPath),
            result.plotMimeType,
          )
        : null;
    return {
      ...result,
      mode: "api",
      plotPreview,
    };
  } finally {
    try {
      deleteWorkspacePath(user, runRoot);
    } catch {
      // Best-effort cleanup for temporary tool workspaces.
    }
  }
}

export async function runPrimerDesignerTool(
  db: Database,
  user: AgentAuthUser,
  input: PrimerDesignerToolRequest,
): Promise<PrimerDesignerToolResult> {
  await listSkillCatalogForUser(db, user);
  await installCapabilityPackForUser(db, user, "python-basic");
  const runRoot = buildToolRunRoot("primer-designer");
  createWorkspaceDirectory(user, runRoot);

  try {
    const resolvedSource =
      input.inputType === "accession"
        ? await resolvePrimerDesignerAccession(input.sourceText.trim())
        : null;
    const argv = [
      PRIMER_DESIGNER_RUNTIME_SCRIPT,
      "--input-type",
      resolvedSource ? "sequence" : input.inputType,
      "--source-text",
      resolvedSource ? resolvedSource.sequence : input.sourceText,
      "--index-number",
      String(input.indexNumber),
      "--initials",
      input.initials,
      "--output-dir",
      "output",
      "--json",
    ];
    if (resolvedSource) {
      argv.push("--gene-name", resolvedSource.geneName);
    } else if (input.geneName) {
      argv.push("--gene-name", input.geneName);
    }
    if (input.generateFragments) argv.push("--generate-fragments");

    const job = await submitExecJob(db, user, {
      capabilityName: "python-basic",
      workingDirectory: runRoot,
      timeoutMs: 120_000,
      argv,
    });
    const result = parseExecJobJson<PrimerDesignerExecResult>(
      job,
      "Primer Designer did not return a result.",
    );
    return {
      ...result,
      input: {
        ...result.input,
        inputType: input.inputType,
      },
      source: resolvedSource
        ? {
            ...result.source,
            kind: "accession",
            accession: resolvedSource.accession,
            geneName: resolvedSource.geneName,
            recordName: resolvedSource.recordName,
            description: resolvedSource.description,
          }
        : result.source,
      mode: "api",
    };
  } finally {
    try {
      deleteWorkspacePath(user, runRoot);
    } catch {
      // Best-effort cleanup for temporary tool workspaces.
    }
  }
}

export async function runProteinParametersTool(
  db: Database,
  user: AgentAuthUser,
  input: ProteinParametersToolRequest,
): Promise<ProteinParametersToolResult> {
  await listSkillCatalogForUser(db, user);
  await installCapabilityPackForUser(db, user, "python-basic");
  const runRoot = buildToolRunRoot("protparam");
  createWorkspaceDirectory(user, runRoot);

  try {
    const argv = [PROTPARAM_RUNTIME_SCRIPT, "--sequence", input.sequence, "--json"];
    if (input.includePurification) argv.push("--purification");

    const job = await submitExecJob(db, user, {
      capabilityName: "python-basic",
      workingDirectory: runRoot,
      timeoutMs: 60_000,
      argv,
    });
    const result = parseExecJobJson<ProteinParametersExecResult>(
      job,
      "Protein Parameters did not return a result.",
    );
    return {
      ...result,
      mode: "api",
      input: {
        includePurification: input.includePurification,
      },
    };
  } finally {
    try {
      deleteWorkspacePath(user, runRoot);
    } catch {
      // Best-effort cleanup for temporary tool workspaces.
    }
  }
}

export { parseNcbiCdsFasta };

export async function runChromatogramTool(
  db: Database,
  user: AgentAuthUser,
  file: { originalName: string; content: Buffer },
  options: ChromatogramToolRequest,
): Promise<ChromatogramToolResult> {
  const normalizedFileName = sanitizeWorkspaceFileName(
    file.originalName,
    "chromatogram.res",
  );
  const ext = path.extname(normalizedFileName).toLowerCase();
  if (ext !== ".res" && ext !== ".zip") {
    throw new Error("Chromatogram uploads must be .res or .zip files.");
  }

  await listSkillCatalogForUser(db, user);
  await installCapabilityPackForUser(db, user, "akta-chromatogram");
  const runRoot = buildToolRunRoot("chromatogram");
  createWorkspaceDirectory(user, runRoot);

  try {
    const inputPath = joinWorkspacePath(runRoot, "input", normalizedFileName);
    writeWorkspaceBinaryFile(user, inputPath, file.content);

    const argv = [
      AKTA_RUNTIME_SCRIPT,
      "--input",
      joinWorkspacePath("input", normalizedFileName),
      "--output-dir",
      "output",
      "--extract",
      options.extract,
      "--plot-format",
      options.plotFormat,
      "--dpi",
      String(options.dpi),
      "--par1",
      options.par1,
    ];
    if (options.xmin != null) argv.push("--xmin", String(options.xmin));
    if (options.xmax != null) argv.push("--xmax", String(options.xmax));
    if (options.inject != null) argv.push("--inject", String(options.inject));
    if (options.reduce != null) argv.push("--reduce", String(options.reduce));
    if (options.autozero) argv.push("--autozero");
    argv.push("--palette", options.palette);
    argv.push("--line-width", String(options.lineWidth));
    argv.push("--font-scale", String(options.fontScale));
    for (const track of options.selectedTracks) argv.push("--track", track);
    if (options.par2) argv.push("--par2", options.par2);
    if (options.showPoints) argv.push("--show-points");
    if (options.noFractions) argv.push("--no-fractions");

    const job = await submitExecJob(db, user, {
      capabilityName: "akta-chromatogram",
      workingDirectory: runRoot,
      timeoutMs: 120_000,
      argv,
    });
    const result = parseExecJobJson<ChromatogramExecResult>(
      job,
      "Chromatogram rendering did not return a result.",
    );
    const previewOutput = pickChromatogramPreview(result.outputs);
    const plotPreview = previewOutput
      ? toPreview(
          readWorkspaceBinaryFile(
            user,
            joinWorkspacePath(runRoot, previewOutput.path),
          ).content,
          previewOutput.name,
          previewOutput.mimeType,
        )
      : null;
    return {
      ...result,
      mode: "api",
      options,
      plotPreview,
    };
  } finally {
    try {
      deleteWorkspacePath(user, runRoot);
    } catch {
      // Best-effort cleanup for temporary tool workspaces.
    }
  }
}
