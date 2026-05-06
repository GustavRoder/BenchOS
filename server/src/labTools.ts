import fs from "node:fs";
import path from "node:path";

import { z } from "zod";

import { projectRootDir, resolveRuntimePath } from "./runtimeConfig.js";

export const BIGBAC_VECTOR_IDS = ["a", "b", "c", "d", "e"] as const;
export type BigBacVectorId = (typeof BIGBAC_VECTOR_IDS)[number];

export const PLASMID_BACKBONE_IDS = [
  "438-A",
  "438-B",
  "438-C",
  "1-B",
  "1-C",
  "1-O",
] as const;
export type PlasmidBackboneId = (typeof PLASMID_BACKBONE_IDS)[number];

export const BENCHOS_BUFFER_STOCK_NAMES = [
  "HEPES-NaOH (pH 7.4)",
  "HEPES-NaOH (pH 7.5)",
  "HEPES-NaOH (pH 8.0)",
  "Tris-HCl (pH 7.4)",
  "Tris-HCl (pH 8.0)",
  "Tris-HCl (pH 8.5)",
  "NaCl",
  "KCl",
  "MgCl2",
  "CaCl2",
  "Glycerol, 100%",
  "Glycerol, 50%",
  "Imidazole",
  "EDTA",
  "DTT",
  "TCEP",
  "Protease Inhibitor",
  "PMSF",
  "Triton X-100",
  "NP-40",
  "SDS",
  "β-Mercaptoethanol",
  "Sodium Phosphate (pH 7.4)",
  "Potassium Phosphate (pH 7.4)",
] as const;
export type BufferStockName = (typeof BENCHOS_BUFFER_STOCK_NAMES)[number];

export const BENCHOS_BUFFER_CONCENTRATION_UNITS = [
  "mM",
  "M",
  "%",
  "X",
  "µM",
  "mg/mL",
] as const;
export type BufferConcentrationUnit =
  (typeof BENCHOS_BUFFER_CONCENTRATION_UNITS)[number];

export const BENCHOS_BUFFER_VOLUME_UNITS = ["L", "mL", "µL"] as const;
export type BufferVolumeUnit = (typeof BENCHOS_BUFFER_VOLUME_UNITS)[number];

export const BUFFER_PRESET_IDS = [
  "lysis",
  "wash",
  "elution",
  "dialysis",
  "storage",
  "complexbuffer",
] as const;
export type BufferPresetId = (typeof BUFFER_PRESET_IDS)[number];

type LabToolkitSequenceStore = {
  pbig_vectors: Record<string, string>;
  pbig_insert_front: string[];
  pbig_insert_back: string[];
  plasmids: Record<string, { front: string; back: string }>;
};

type NcbiDnaSource = {
  kind: "accession";
  accession: string;
  recordName: string | null;
  description: string | null;
  sequence: string;
  sourceLabel: string;
};

export type ResolvedDnaSource =
  | {
      kind: "sequence";
      accession: null;
      recordName: null;
      description: null;
      sequence: string;
      sourceLabel: "Raw sequence";
    }
  | NcbiDnaSource;

export type DnaSourceResolver = (
  input: { inputType?: "accession" | "sequence" | "auto"; sourceText: string },
) => Promise<ResolvedDnaSource>;

const labToolkitSequenceStoreSchema = z.object({
  pbig_vectors: z.record(z.string().min(1)),
  pbig_insert_front: z.array(z.string().min(1)).min(5),
  pbig_insert_back: z.array(z.string().min(1)).min(5),
  plasmids: z.record(
    z.object({
      front: z.string().min(1),
      back: z.string().min(1),
    }),
  ),
});

const NCBI_ACCESSION_PATTERN =
  /^(?:[A-Z]{1,2}_?\d+(?:\.\d+)?|[A-Z]{2}\d{6,}|[A-Z]{4}\d{8,})(?:\.\d+)?$/i;
const IUPAC_DNA_PATTERN = /^[ACGTRYSWKMBDHVNU]+$/i;
const PBIG_REFERENCE_LENGTH_BP = 5915;
const BIGBAC_VECTOR_TARGET_NG = 50;
const BIGBAC_INSERT_RATIO = 5;

const BIGBAC_VECTOR_LABELS: Record<BigBacVectorId, string> = {
  a: "pBIG1a",
  b: "pBIG1b",
  c: "pBIG1c",
  d: "pBIG1d",
  e: "pBIG1e",
};

const PLASMID_BACKBONE_LABELS: Record<PlasmidBackboneId, string> = {
  "438-A": "438-A",
  "438-B": "438-B",
  "438-C": "438-C",
  "1-B": "1-B",
  "1-C": "1-C",
  "1-O": "1-O",
};

export const BENCHOS_BUFFER_STOCK_SOLUTIONS: Record<
  BufferStockName,
  { concentration: number; unit: BufferConcentrationUnit }
> = {
  "HEPES-NaOH (pH 7.4)": { concentration: 1, unit: "M" },
  "HEPES-NaOH (pH 7.5)": { concentration: 1, unit: "M" },
  "HEPES-NaOH (pH 8.0)": { concentration: 1, unit: "M" },
  "Tris-HCl (pH 7.4)": { concentration: 1, unit: "M" },
  "Tris-HCl (pH 8.0)": { concentration: 1, unit: "M" },
  "Tris-HCl (pH 8.5)": { concentration: 1, unit: "M" },
  NaCl: { concentration: 5, unit: "M" },
  KCl: { concentration: 2, unit: "M" },
  MgCl2: { concentration: 1, unit: "M" },
  CaCl2: { concentration: 1, unit: "M" },
  "Glycerol, 100%": { concentration: 100, unit: "%" },
  "Glycerol, 50%": { concentration: 50, unit: "%" },
  Imidazole: { concentration: 2, unit: "M" },
  EDTA: { concentration: 0.5, unit: "M" },
  DTT: { concentration: 1, unit: "M" },
  TCEP: { concentration: 0.5, unit: "M" },
  "Protease Inhibitor": { concentration: 100, unit: "X" },
  PMSF: { concentration: 100, unit: "mM" },
  "Triton X-100": { concentration: 20, unit: "%" },
  "NP-40": { concentration: 20, unit: "%" },
  SDS: { concentration: 20, unit: "%" },
  "β-Mercaptoethanol": { concentration: 14.3, unit: "M" },
  "Sodium Phosphate (pH 7.4)": { concentration: 1, unit: "M" },
  "Potassium Phosphate (pH 7.4)": { concentration: 1, unit: "M" },
};

export const BENCHOS_BUFFER_PRESETS: Record<
  BufferPresetId,
  {
    name: string;
    volume: number;
    unit: BufferVolumeUnit;
    components: Array<{
      stockName: BufferStockName;
      concentration: number;
      unit: BufferConcentrationUnit;
    }>;
  }
> = {
  lysis: {
    name: "Lysis Buffer",
    volume: 2,
    unit: "L",
    components: [
      { stockName: "HEPES-NaOH (pH 7.4)", concentration: 20, unit: "mM" },
      { stockName: "NaCl", concentration: 500, unit: "mM" },
      { stockName: "Imidazole", concentration: 50, unit: "mM" },
      { stockName: "Protease Inhibitor", concentration: 1, unit: "X" },
      { stockName: "Glycerol, 100%", concentration: 10, unit: "%" },
      { stockName: "TCEP", concentration: 1, unit: "mM" },
    ],
  },
  wash: {
    name: "High Salt Wash Buffer",
    volume: 500,
    unit: "mL",
    components: [
      { stockName: "HEPES-NaOH (pH 7.4)", concentration: 20, unit: "mM" },
      { stockName: "NaCl", concentration: 1000, unit: "mM" },
      { stockName: "Imidazole", concentration: 50, unit: "mM" },
      { stockName: "Glycerol, 100%", concentration: 10, unit: "%" },
      { stockName: "TCEP", concentration: 1, unit: "mM" },
    ],
  },
  elution: {
    name: "Elution Buffer",
    volume: 500,
    unit: "mL",
    components: [
      { stockName: "HEPES-NaOH (pH 7.4)", concentration: 20, unit: "mM" },
      { stockName: "NaCl", concentration: 150, unit: "mM" },
      { stockName: "Imidazole", concentration: 500, unit: "mM" },
      { stockName: "Glycerol, 100%", concentration: 10, unit: "%" },
      { stockName: "TCEP", concentration: 1, unit: "mM" },
    ],
  },
  dialysis: {
    name: "Dialysis Buffer",
    volume: 1,
    unit: "L",
    components: [
      { stockName: "HEPES-NaOH (pH 7.4)", concentration: 20, unit: "mM" },
      { stockName: "NaCl", concentration: 150, unit: "mM" },
      { stockName: "Imidazole", concentration: 50, unit: "mM" },
      { stockName: "Glycerol, 100%", concentration: 10, unit: "%" },
      { stockName: "TCEP", concentration: 1, unit: "mM" },
    ],
  },
  storage: {
    name: "SEC Buffer",
    volume: 500,
    unit: "mL",
    components: [
      { stockName: "HEPES-NaOH (pH 7.5)", concentration: 20, unit: "mM" },
      { stockName: "NaCl", concentration: 150, unit: "mM" },
      { stockName: "Glycerol, 100%", concentration: 50, unit: "%" },
      { stockName: "TCEP", concentration: 1, unit: "mM" },
    ],
  },
  complexbuffer: {
    name: "Complex Formation Buffer",
    volume: 500,
    unit: "mL",
    components: [
      { stockName: "HEPES-NaOH (pH 7.4)", concentration: 20, unit: "mM" },
      { stockName: "NaCl", concentration: 100, unit: "mM" },
      { stockName: "Glycerol, 100%", concentration: 10, unit: "%" },
      { stockName: "MgCl2", concentration: 1, unit: "mM" },
      { stockName: "TCEP", concentration: 1, unit: "mM" },
    ],
  },
};

export const bigBacToolRequestSchema = z.object({
  vectorType: z.enum(BIGBAC_VECTOR_IDS),
  vectorConcentrationNgPerUl: z.number().positive().max(100_000),
  inserts: z
    .array(
      z.object({
        sourceText: z.string().trim().min(1).max(200_000),
        concentrationNgPerUl: z.number().positive().max(100_000),
      }),
    )
    .min(1)
    .max(5),
});

export type BigBacToolRequest = z.infer<typeof bigBacToolRequestSchema>;

export const plasmidCreatorToolRequestSchema = z.object({
  inputType: z.enum(["accession", "sequence"]),
  sourceText: z.string().trim().min(1).max(200_000),
  backboneId: z.enum(PLASMID_BACKBONE_IDS),
});

export type PlasmidCreatorToolRequest = z.infer<
  typeof plasmidCreatorToolRequestSchema
>;

export const pcrCalculatorToolRequestSchema = z
  .object({
    templateType: z.enum(["plasmid", "cdna"]),
    plasmidConcentrationNgPerUl: z.number().positive().max(100_000).optional(),
    masterMixReactions: z.number().int().min(0).max(384).default(0),
  })
  .superRefine((value, ctx) => {
    if (
      value.templateType === "plasmid" &&
      value.plasmidConcentrationNgPerUl == null
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["plasmidConcentrationNgPerUl"],
        message: "Plasmid concentration is required for plasmid template runs.",
      });
    }
  });

export type PcrCalculatorToolRequest = z.infer<
  typeof pcrCalculatorToolRequestSchema
>;

export const bufferCalculatorToolRequestSchema = z.object({
  bufferName: z.string().trim().max(160).optional(),
  finalVolume: z.number().positive().max(1_000_000),
  volumeUnit: z.enum(BENCHOS_BUFFER_VOLUME_UNITS),
  components: z
    .array(
      z.object({
        stockName: z.enum(BENCHOS_BUFFER_STOCK_NAMES),
        finalConcentration: z.number().positive().max(1_000_000),
        finalUnit: z.enum(BENCHOS_BUFFER_CONCENTRATION_UNITS),
      }),
    )
    .min(1)
    .max(32),
});

export type BufferCalculatorToolRequest = z.infer<
  typeof bufferCalculatorToolRequestSchema
>;

type CachedToolkitSequenceStore = LabToolkitSequenceStore | null;
let cachedToolkitSequenceStore: CachedToolkitSequenceStore = null;

function roundToHundredths(value: number) {
  return Math.round(value * 100) / 100;
}

function roundToTenths(value: number) {
  return Math.round(value * 10) / 10;
}

function resolveToolkitDataFilePath() {
  const configuredPath = process.env.LABBOOK_BENCHOS_TOOLKIT_DATA_FILE?.trim();
  if (configuredPath) {
    return resolveRuntimePath(configuredPath, projectRootDir);
  }
  return path.join(
    projectRootDir,
    "server",
    "tool_data",
    "benchos_toolkit_sequences.json",
  );
}

function assertValidToolkitDnaFragment(fragment: string, label: string) {
  const normalized = fragment.trim().replace(/\s+/g, "").replace(/-/g, "");
  if (!normalized) {
    throw new Error(`BenchOS toolkit data contains an empty DNA fragment for ${label}.`);
  }
  if (!IUPAC_DNA_PATTERN.test(normalized)) {
    throw new Error(
      `BenchOS toolkit data contains a non-DNA fragment for ${label}.`,
    );
  }
}

function readToolkitSequenceStore() {
  if (cachedToolkitSequenceStore) return cachedToolkitSequenceStore;
  const filePath = resolveToolkitDataFilePath();
  const raw = fs.readFileSync(filePath, "utf-8");
  const parsed = labToolkitSequenceStoreSchema.parse(JSON.parse(raw));
  for (const [vectorId, sequence] of Object.entries(parsed.pbig_vectors)) {
    assertValidToolkitDnaFragment(sequence, `pBIG vector ${vectorId}`);
  }
  parsed.pbig_insert_front.forEach((sequence, index) => {
    assertValidToolkitDnaFragment(sequence, `pBIG insert front ${index + 1}`);
  });
  parsed.pbig_insert_back.forEach((sequence, index) => {
    assertValidToolkitDnaFragment(sequence, `pBIG insert back ${index + 1}`);
  });
  for (const [backboneId, fragments] of Object.entries(parsed.plasmids)) {
    assertValidToolkitDnaFragment(fragments.front, `plasmid ${backboneId} front`);
    assertValidToolkitDnaFragment(fragments.back, `plasmid ${backboneId} back`);
  }
  cachedToolkitSequenceStore = parsed;
  return parsed;
}

function normalizeRawDnaSequence(sequence: string) {
  const normalized = sequence.trim().replace(/\s+/g, "").replace(/-/g, "").toUpperCase();
  if (!normalized) {
    throw new Error("Provide a DNA sequence.");
  }
  if (!IUPAC_DNA_PATTERN.test(normalized)) {
    throw new Error(
      "DNA sequence input must contain valid IUPAC DNA characters only.",
    );
  }
  return normalized.replace(/U/g, "T");
}

function looksLikeNcbiAccession(value: string) {
  return NCBI_ACCESSION_PATTERN.test(value.trim());
}

async function fetchTextWithTimeout(url: string, timeoutMs = 15_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: "text/plain, text/*;q=0.9, */*;q=0.1",
      },
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(text.trim() || `Request failed with ${response.status}.`);
    }
    return text;
  } finally {
    clearTimeout(timer);
  }
}

export function parseNcbiNucleotideFasta(fastaText: string, accession: string) {
  const trimmed = fastaText.trim();
  if (!trimmed.startsWith(">")) {
    throw new Error(`BenchOS received an invalid NCBI FASTA response for ${accession}.`);
  }

  const [headerLine, ...sequenceLines] = trimmed.split(/\r?\n/);
  const header = headerLine.replace(/^>/, "").trim();
  const [recordName = accession, ...descriptionParts] = header.split(/\s+/);
  const sequence = normalizeRawDnaSequence(sequenceLines.join(""));
  if (!sequence) {
    throw new Error(`NCBI returned an empty nucleotide sequence for ${accession}.`);
  }

  return {
    accession,
    recordName: recordName || accession,
    description: descriptionParts.join(" ").trim() || null,
    sequence,
  };
}

async function fetchNcbiNucleotideSequence(accession: string) {
  const normalizedAccession = accession.trim();
  const url = new URL("https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi");
  url.searchParams.set("db", "nucleotide");
  url.searchParams.set("id", normalizedAccession);
  url.searchParams.set("rettype", "fasta");
  url.searchParams.set("retmode", "text");
  url.searchParams.set(
    "tool",
    process.env.BENCHOS_NCBI_TOOL?.trim() || "BenchOS",
  );
  if (process.env.BENCHOS_NCBI_EMAIL?.trim()) {
    url.searchParams.set("email", process.env.BENCHOS_NCBI_EMAIL.trim());
  }

  const fastaText = await fetchTextWithTimeout(url.toString());
  if (/error/i.test(fastaText) && !fastaText.trim().startsWith(">")) {
    throw new Error(
      `BenchOS could not resolve accession ${normalizedAccession} from NCBI.`,
    );
  }
  const parsed = parseNcbiNucleotideFasta(fastaText, normalizedAccession);
  return {
    kind: "accession" as const,
    accession: normalizedAccession,
    recordName: parsed.recordName,
    description: parsed.description,
    sequence: parsed.sequence,
    sourceLabel: normalizedAccession,
  };
}

export async function resolveLabToolkitDnaSource(input: {
  inputType?: "accession" | "sequence" | "auto";
  sourceText: string;
}): Promise<ResolvedDnaSource> {
  const sourceText = input.sourceText.trim();
  if (!sourceText) {
    throw new Error("Provide an accession or DNA sequence.");
  }

  const inputType = input.inputType ?? "auto";
  if (inputType === "sequence") {
    return {
      kind: "sequence",
      accession: null,
      recordName: null,
      description: null,
      sequence: normalizeRawDnaSequence(sourceText),
      sourceLabel: "Raw sequence",
    };
  }
  if (inputType === "accession") {
    return fetchNcbiNucleotideSequence(sourceText);
  }

  if (looksLikeNcbiAccession(sourceText)) {
    return fetchNcbiNucleotideSequence(sourceText);
  }

  return {
    kind: "sequence",
    accession: null,
    recordName: null,
    description: null,
    sequence: normalizeRawDnaSequence(sourceText),
    sourceLabel: "Raw sequence",
  };
}

export async function runBigBacAssembler(
  request: BigBacToolRequest,
  options?: { resolveDnaSource?: DnaSourceResolver },
) {
  const toolkitData = readToolkitSequenceStore();
  const vectorSequence = toolkitData.pbig_vectors[request.vectorType];
  if (!vectorSequence) {
    throw new Error(`Unknown pBIG1 vector "${request.vectorType}".`);
  }

  const resolveDnaSource =
    options?.resolveDnaSource ?? resolveLabToolkitDnaSource;

  const inserts = [];
  let totalSampleVolumeUl = BIGBAC_VECTOR_TARGET_NG / request.vectorConcentrationNgPerUl;
  let assembledSequence = vectorSequence;

  for (let index = 0; index < request.inserts.length; index += 1) {
    const insertRequest = request.inserts[index];
    const resolved = await resolveDnaSource({
      inputType: "auto",
      sourceText: insertRequest.sourceText,
    });
    const insertMassNg =
      (BIGBAC_INSERT_RATIO *
        BIGBAC_VECTOR_TARGET_NG *
        resolved.sequence.length) /
      PBIG_REFERENCE_LENGTH_BP;
    const insertVolumeUl = insertMassNg / insertRequest.concentrationNgPerUl;
    totalSampleVolumeUl += insertVolumeUl;

    const backIndex =
      index === request.inserts.length - 1 ? 4 : index;
    assembledSequence +=
      toolkitData.pbig_insert_front[index] +
      resolved.sequence +
      toolkitData.pbig_insert_back[backIndex];

    inserts.push({
      index: index + 1,
      name: `Cas${index + 1}`,
      sourceKind: resolved.kind,
      sourceLabel:
        resolved.kind === "accession"
          ? resolved.recordName || resolved.accession
          : resolved.sourceLabel,
      accession: resolved.accession,
      recordName: resolved.recordName,
      description: resolved.description,
      concentrationNgPerUl: insertRequest.concentrationNgPerUl,
      sequenceLengthBp: resolved.sequence.length,
      massNg: roundToHundredths(insertMassNg),
      volumeUl: roundToHundredths(insertVolumeUl),
      sequence: resolved.sequence,
    });
  }

  const vectorVolumeUl = BIGBAC_VECTOR_TARGET_NG / request.vectorConcentrationNgPerUl;
  const roundedTotalSampleVolumeUl = roundToHundredths(totalSampleVolumeUl);

  let reactionVolumeUl: 10 | 20;
  let bufferVolumeUl: 5 | 10;
  let waterVolumeUl: number;
  if (totalSampleVolumeUl <= 5) {
    reactionVolumeUl = 10;
    bufferVolumeUl = 5;
    waterVolumeUl = 5 - totalSampleVolumeUl;
  } else if (totalSampleVolumeUl <= 10) {
    reactionVolumeUl = 20;
    bufferVolumeUl = 10;
    waterVolumeUl = 10 - totalSampleVolumeUl;
  } else {
    throw new Error(
      "Total insert plus vector volume exceeds the supported standard HiFi assembly setup.",
    );
  }

  return {
    inputs: {
      vectorType: request.vectorType,
      vectorLabel: BIGBAC_VECTOR_LABELS[request.vectorType],
      vectorConcentrationNgPerUl: request.vectorConcentrationNgPerUl,
      insertCount: request.inserts.length,
    },
    vector: {
      label: BIGBAC_VECTOR_LABELS[request.vectorType],
      sequenceLengthBp: vectorSequence.length,
      amountNg: BIGBAC_VECTOR_TARGET_NG,
      referenceLengthBp: PBIG_REFERENCE_LENGTH_BP,
      volumeUl: roundToHundredths(vectorVolumeUl),
    },
    inserts,
    reaction: {
      totalSampleVolumeUl: roundedTotalSampleVolumeUl,
      reactionVolumeUl,
      bufferVolumeUl,
      waterVolumeUl: roundToHundredths(waterVolumeUl),
    },
    assembly: {
      sequence: assembledSequence,
      lengthBp: assembledSequence.length,
    },
    notes: [
      "Insert masses follow the existing BenchOS toolkit proportional-to-length HiFi assembly heuristic based on a 5915 bp pBIG1 reference.",
      "The final insert uses the terminal pBIG1 back fragment to preserve the current assembly convention from the public toolkit.",
    ],
  };
}

export async function runPlasmidCreatorTool(
  request: PlasmidCreatorToolRequest,
  options?: { resolveDnaSource?: DnaSourceResolver },
) {
  const toolkitData = readToolkitSequenceStore();
  const backbone = toolkitData.plasmids[request.backboneId];
  if (!backbone) {
    throw new Error(`Unknown plasmid backbone "${request.backboneId}".`);
  }

  const resolveDnaSource =
    options?.resolveDnaSource ?? resolveLabToolkitDnaSource;
  const resolved = await resolveDnaSource({
    inputType: request.inputType,
    sourceText: request.sourceText,
  });

  const plasmidSequence = `${backbone.front}${resolved.sequence}${backbone.back}`;

  return {
    inputs: {
      backboneId: request.backboneId,
      backboneLabel: PLASMID_BACKBONE_LABELS[request.backboneId],
      inputType: request.inputType,
    },
    source: {
      kind: resolved.kind,
      accession: resolved.accession,
      recordName: resolved.recordName,
      description: resolved.description,
      sequenceLengthBp: resolved.sequence.length,
      sourceLabel:
        resolved.kind === "accession"
          ? resolved.recordName || resolved.accession
          : resolved.sourceLabel,
      sequence: resolved.sequence,
    },
    backbone: {
      id: request.backboneId,
      label: PLASMID_BACKBONE_LABELS[request.backboneId],
      frontLengthBp: backbone.front.length,
      backLengthBp: backbone.back.length,
    },
    plasmid: {
      sequence: plasmidSequence,
      lengthBp: plasmidSequence.length,
    },
    notes: [
      "Backbone assembly uses the BenchOS toolkit front/back backbone fragments bundled with BenchOS.",
      "NCBI accession input resolves the nucleotide FASTA sequence directly before backbone insertion.",
    ],
  };
}

export function runPcrCalculatorTool(request: PcrCalculatorToolRequest) {
  let templateVolumeUl = 0.5;
  let dilution: null | {
    targetConcentrationNgPerUl: 100;
    finalDilutionVolumeUl: 10;
    plasmidVolumeUl: number;
    waterVolumeUl: number;
  } = null;

  if (request.templateType === "plasmid") {
    const plasmidConcentrationNgPerUl =
      request.plasmidConcentrationNgPerUl ?? 0;
    const plasmidVolumeUl = 50 / plasmidConcentrationNgPerUl;

    if (plasmidVolumeUl < 0.5) {
      const plasmidVolumeDilutedUl =
        (100 * 10) / plasmidConcentrationNgPerUl;
      dilution = {
        targetConcentrationNgPerUl: 100,
        finalDilutionVolumeUl: 10,
        plasmidVolumeUl: roundToTenths(plasmidVolumeDilutedUl),
        waterVolumeUl: roundToTenths(10 - plasmidVolumeDilutedUl),
      };
      templateVolumeUl = 0.5;
    } else {
      templateVolumeUl = roundToTenths(plasmidVolumeUl);
    }
  }

  const singleReactionComponents = {
    bufferUl: 10,
    dntpMixUl: 1,
    primerOneUl: 1,
    primerTwoUl: 1,
    templateUl: templateVolumeUl,
    polymeraseUl: 0.5,
    dmsoUl: 3,
    waterUl: 0,
  };
  const fixedWithoutWaterUl =
    singleReactionComponents.bufferUl +
    singleReactionComponents.dntpMixUl +
    singleReactionComponents.primerOneUl +
    singleReactionComponents.primerTwoUl +
    singleReactionComponents.templateUl +
    singleReactionComponents.polymeraseUl +
    singleReactionComponents.dmsoUl;
  singleReactionComponents.waterUl = roundToTenths(50 - fixedWithoutWaterUl);

  const masterMixReactions = request.masterMixReactions ?? 0;
  const masterMixMultiplier =
    masterMixReactions > 0 ? masterMixReactions + 0.5 : 0;
  const masterMixPerReactionUl =
    singleReactionComponents.bufferUl +
    singleReactionComponents.dntpMixUl +
    singleReactionComponents.templateUl +
    singleReactionComponents.polymeraseUl +
    singleReactionComponents.dmsoUl +
    singleReactionComponents.waterUl;

  return {
    inputs: {
      templateType: request.templateType,
      plasmidConcentrationNgPerUl:
        request.templateType === "plasmid"
          ? request.plasmidConcentrationNgPerUl ?? null
          : null,
      masterMixReactions,
    },
    dilution,
    singleReaction: {
      totalVolumeUl: 50,
      components: singleReactionComponents,
    },
    masterMix:
      masterMixReactions > 0
        ? {
            reactionCount: masterMixReactions,
            multiplier: masterMixMultiplier,
            volumePerReactionUl: roundToTenths(masterMixPerReactionUl),
            includesTemplate: true,
            excludesPrimers: true,
            primerOnePerReactionUl: singleReactionComponents.primerOneUl,
            primerTwoPerReactionUl: singleReactionComponents.primerTwoUl,
            components: {
              bufferUl: roundToTenths(
                singleReactionComponents.bufferUl * masterMixMultiplier,
              ),
              dntpMixUl: roundToTenths(
                singleReactionComponents.dntpMixUl * masterMixMultiplier,
              ),
              templateUl: roundToTenths(
                singleReactionComponents.templateUl * masterMixMultiplier,
              ),
              polymeraseUl: roundToTenths(
                singleReactionComponents.polymeraseUl * masterMixMultiplier,
              ),
              dmsoUl: roundToTenths(
                singleReactionComponents.dmsoUl * masterMixMultiplier,
              ),
              waterUl: roundToTenths(
                singleReactionComponents.waterUl * masterMixMultiplier,
              ),
            },
          }
        : null,
    notes: [
      "This preserves the current BenchOS PCR calculator convention of adding 0.5 extra reactions to the master mix.",
      "The master mix output excludes primers but keeps template DNA, matching the current public calculator behavior.",
    ],
  };
}

function convertVolumeToMl(value: number, unit: BufferVolumeUnit) {
  if (unit === "L") return value * 1000;
  if (unit === "µL") return value / 1000;
  return value;
}

function convertMolarityToM(
  value: number,
  unit: Extract<BufferConcentrationUnit, "M" | "mM" | "µM">,
) {
  if (unit === "mM") return value / 1000;
  if (unit === "µM") return value / 1_000_000;
  return value;
}

function formatVolumeDisplay(volumeMl: number) {
  if (volumeMl < 1) {
    return `${Math.round(volumeMl * 1000)} µL`;
  }
  return `${roundToTenths(volumeMl)} mL`;
}

function calculateComponentVolumeMl(input: {
  stockConcentration: number;
  stockUnit: BufferConcentrationUnit;
  finalConcentration: number;
  finalUnit: BufferConcentrationUnit;
  finalVolumeMl: number;
}) {
  if (
    input.stockUnit === "%" &&
    input.finalUnit === "%"
  ) {
    return (input.finalConcentration / input.stockConcentration) * input.finalVolumeMl;
  }
  if (
    input.stockUnit === "X" &&
    input.finalUnit === "X"
  ) {
    return (input.finalConcentration / input.stockConcentration) * input.finalVolumeMl;
  }
  if (
    (input.stockUnit === "M" ||
      input.stockUnit === "mM" ||
      input.stockUnit === "µM") &&
    (input.finalUnit === "M" ||
      input.finalUnit === "mM" ||
      input.finalUnit === "µM")
  ) {
    const stockM = convertMolarityToM(input.stockConcentration, input.stockUnit);
    const finalM = convertMolarityToM(input.finalConcentration, input.finalUnit);
    return (finalM / stockM) * input.finalVolumeMl;
  }
  if (input.stockUnit === "mg/mL" && input.finalUnit === "mg/mL") {
    return (input.finalConcentration / input.stockConcentration) * input.finalVolumeMl;
  }
  throw new Error(
    `Unsupported concentration conversion from ${input.stockUnit} to ${input.finalUnit}.`,
  );
}

export function runBufferCalculatorTool(request: BufferCalculatorToolRequest) {
  const bufferName = request.bufferName?.trim() || "Buffer";
  const finalVolumeMl = convertVolumeToMl(request.finalVolume, request.volumeUnit);
  let waterVolumeMl = finalVolumeMl;

  const components = request.components.map((component) => {
    const stock = BENCHOS_BUFFER_STOCK_SOLUTIONS[component.stockName];
    const volumeMl = calculateComponentVolumeMl({
      stockConcentration: stock.concentration,
      stockUnit: stock.unit,
      finalConcentration: component.finalConcentration,
      finalUnit: component.finalUnit,
      finalVolumeMl,
    });
    waterVolumeMl -= volumeMl;
    return {
      stockName: component.stockName,
      stockConcentration: stock.concentration,
      stockUnit: stock.unit,
      finalConcentration: component.finalConcentration,
      finalUnit: component.finalUnit,
      volumeMl: roundToHundredths(volumeMl),
      volumeDisplay: formatVolumeDisplay(volumeMl),
    };
  });

  if (waterVolumeMl < -0.0001) {
    throw new Error(
      "Component volumes exceed the requested final buffer volume.",
    );
  }

  const roundedWaterVolumeMl = Math.max(0, roundToHundredths(waterVolumeMl));
  const recipeLines = [
    `${bufferName} (${request.finalVolume} ${request.volumeUnit})`,
    ...components.map(
      (component) =>
        `${component.finalConcentration} ${component.finalUnit} ${component.stockName} -> ${component.volumeDisplay} of ${component.stockConcentration} ${component.stockUnit} ${component.stockName}`,
    ),
  ];
  if (roundedWaterVolumeMl > 0) {
    recipeLines.push(`H2O -> ${formatVolumeDisplay(roundedWaterVolumeMl)}`);
  }

  return {
    bufferName,
    finalVolume: {
      value: request.finalVolume,
      unit: request.volumeUnit,
      volumeMl: roundToHundredths(finalVolumeMl),
    },
    components,
    waterVolumeMl: roundedWaterVolumeMl,
    waterVolumeDisplay:
      roundedWaterVolumeMl > 0
        ? formatVolumeDisplay(roundedWaterVolumeMl)
        : null,
    recipeLines,
    recipeText: recipeLines.join("\n"),
    notes: [
      "Volumes are calculated from the selected stock solutions using the current BenchOS toolkit stock database.",
      "Unsupported unit conversions are rejected explicitly instead of silently producing an invalid recipe.",
    ],
  };
}
