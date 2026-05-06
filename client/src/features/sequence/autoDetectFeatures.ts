import type { SeqVizPayload } from "../../api";
import { normalizeDnaSequence, reverseComplement } from "./primerUtils";

type SequenceAnnotation = SeqVizPayload["annotations"][number];
type AutoDetectOptions = {
  includeProteinFeatures?: boolean;
};

const AUTO_DETECTED_ID_PREFIX = "seqforge-auto";
const AUTO_DETECTED_NOTE = "Auto-detected by SeqForge.";
const STOP_CODONS = new Set(["TAA", "TAG", "TGA"]);
const MIN_ORF_AA_LENGTH = 80;
const MAX_SEQUENCE_LENGTH_FOR_ORFS = 250_000;

const CODON_TABLE: Record<string, string> = {
  TTT: "F",
  TTC: "F",
  TTA: "L",
  TTG: "L",
  TCT: "S",
  TCC: "S",
  TCA: "S",
  TCG: "S",
  TAT: "Y",
  TAC: "Y",
  TAA: "*",
  TAG: "*",
  TGT: "C",
  TGC: "C",
  TGA: "*",
  TGG: "W",
  CTT: "L",
  CTC: "L",
  CTA: "L",
  CTG: "L",
  CCT: "P",
  CCC: "P",
  CCA: "P",
  CCG: "P",
  CAT: "H",
  CAC: "H",
  CAA: "Q",
  CAG: "Q",
  CGT: "R",
  CGC: "R",
  CGA: "R",
  CGG: "R",
  ATT: "I",
  ATC: "I",
  ATA: "I",
  ATG: "M",
  ACT: "T",
  ACC: "T",
  ACA: "T",
  ACG: "T",
  AAT: "N",
  AAC: "N",
  AAA: "K",
  AAG: "K",
  AGT: "S",
  AGC: "S",
  AGA: "R",
  AGG: "R",
  GTT: "V",
  GTC: "V",
  GTA: "V",
  GTG: "V",
  GCT: "A",
  GCC: "A",
  GCA: "A",
  GCG: "A",
  GAT: "D",
  GAC: "D",
  GAA: "E",
  GAG: "E",
  GGT: "G",
  GGC: "G",
  GGA: "G",
  GGG: "G",
};

const KNOWN_DNA_FEATURES: Array<{
  name: string;
  sequence: string;
  type: string;
  color: string;
}> = [
  {
    name: "T7 promoter",
    sequence: "TAATACGACTCACTATAGGG",
    type: "promoter",
    color: "#22c55e",
  },
  {
    name: "T3 promoter",
    sequence: "AATTAACCCTCACTAAAGGG",
    type: "promoter",
    color: "#22c55e",
  },
  {
    name: "SP6 promoter",
    sequence: "ATTTAGGTGACACTATAG",
    type: "promoter",
    color: "#22c55e",
  },
  {
    name: "lac operator",
    sequence: "AATTGTGAGCGGATAACAATT",
    type: "operator",
    color: "#f59e0b",
  },
  {
    name: "T7 terminator",
    sequence: "GCTAGTTATTGCTCAGCGG",
    type: "terminator",
    color: "#64748b",
  },
  {
    name: "SV40 origin / promoter",
    sequence: "GCCTCCAAAAAAGCCTCCTCACTACTTCTGGAATAGCTCAGAGGCCGAGGCGGCCTCGGCCTCTGCATAAATAAAAAAAATTAGTCAGCCATGGGGCGGAGAATGGGCGGAACTGGGCGGAGTTAGGGGCGGGATGGGCGGAGTTAGGGGCGGGACTATGGTTGCTGACTAATTGAGATGCATGCTTTGCATACTTCTGCCTGCTGGGGAGCCTGGGGACTTTCCACACCTGGTTGCTGACTAATTGAGATGCATGCTTTGCATACTTCTGCCTGCTGGGGAGCCTGGGGACTTTCCACACCCTAACTGACACACATTCCACAGCTGGTTCTTTCCGCCTCAGAAGGTACATATGCTCAAGTTCAGCCTGGTTAAGGACCTT",
    type: "rep_origin",
    color: "#14b8a6",
  },
];

const FIXED_TAGS: Array<{ name: string; aa: string; color: string }> = [
  { name: "TwinStrep-tag", aa: "WSHPQFEKGGGSGGGSWSHPQFEK", color: "#a855f7" },
  { name: "Strep-tag", aa: "WSHPQFEK", color: "#a855f7" },
  { name: "FLAG-tag", aa: "DYKDDDDK", color: "#a855f7" },
  { name: "HA-tag", aa: "YPYDVPDYA", color: "#a855f7" },
  { name: "Myc-tag", aa: "EQKLISEEDL", color: "#a855f7" },
  { name: "V5-tag", aa: "GKPIPNPLLGLDST", color: "#a855f7" },
  { name: "AviTag", aa: "GLNDIFEAQKIEWHE", color: "#a855f7" },
];

const FUSION_TAG_PREFIXES: Array<{ name: string; aa: string; color: string }> = [
  { name: "GST tag", aa: "MSPILGYWKIKGLV", color: "#a855f7" },
  { name: "MBP tag", aa: "MKIEEGKLVI", color: "#a855f7" },
];

const RESISTANCE_MARKERS: Array<{ name: string; motifs: string[]; color: string }> = [
  {
    name: "AmpR / bla TEM-1 beta-lactamase (UniProt P62593)",
    motifs: ["STFKVLLCGAVLS", "VGYIELDLNSGK"],
    color: "#ef4444",
  },
  {
    name: "KanR / NeoR aminoglycoside phosphotransferase (UniProt P00552)",
    motifs: ["GSPAAWVERLFGYDWA", "VTHGDACLPNIMVENG"],
    color: "#ef4444",
  },
];

const PROTEIN_SIGNATURES: Array<{ name: string; motifs: string[]; color: string }> = [
  {
    name: "GFP-like fluorescent protein (UniProt P42212 family)",
    motifs: ["FTGVVPILVELDGDVNGH", "HGMDELYK"],
    color: "#10b981",
  },
  {
    name: "mCherry-like red fluorescent protein",
    motifs: ["MVSKGEEDNMAIIKEFMRF", "GMDELYK"],
    color: "#f43f5e",
  },
  {
    name: "LacI repressor (UniProt P03023 family)",
    motifs: ["MKPVTLYDVAEYAGVS", "YPALFSLE"],
    color: "#f59e0b",
  },
];

type Orf = {
  start: number;
  end: number;
  direction: 1 | -1;
  codingStart: number;
  codingEnd: number;
  protein: string;
};

function translateDna(sequence: string) {
  let protein = "";
  for (let index = 0; index <= sequence.length - 3; index += 3) {
    const aa = CODON_TABLE[sequence.slice(index, index + 3)];
    if (!aa) protein += "X";
    else if (aa === "*") break;
    else protein += aa;
  }
  return protein;
}

function findAllForward(sequence: string, query: string) {
  const hits: number[] = [];
  let index = sequence.indexOf(query);
  while (index >= 0) {
    hits.push(index);
    index = sequence.indexOf(query, index + 1);
  }
  return hits;
}

function makeAutoAnnotation(
  name: string,
  start: number,
  end: number,
  direction: 1 | -1,
  type: string,
  color: string,
  notes = AUTO_DETECTED_NOTE,
): SequenceAnnotation {
  const safeStart = Math.max(0, Math.min(start, end));
  const safeEnd = Math.max(safeStart + 1, Math.max(start, end));
  const idSafeName = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return {
    id: `${AUTO_DETECTED_ID_PREFIX}:${idSafeName}:${safeStart}:${safeEnd}:${direction}`,
    name,
    start: safeStart,
    end: safeEnd,
    direction,
    type,
    color,
    notes,
  };
}

function detectKnownDnaFeatures(sequence: string): SequenceAnnotation[] {
  const annotations: SequenceAnnotation[] = [];
  const reverse = reverseComplement(sequence);
  for (const feature of KNOWN_DNA_FEATURES) {
    const featureSequence = normalizeDnaSequence(feature.sequence);
    for (const start of findAllForward(sequence, featureSequence)) {
      annotations.push(makeAutoAnnotation(feature.name, start, start + featureSequence.length, 1, feature.type, feature.color));
    }
    for (const reverseStart of findAllForward(reverse, featureSequence)) {
      const start = sequence.length - reverseStart - featureSequence.length;
      annotations.push(makeAutoAnnotation(feature.name, start, start + featureSequence.length, -1, feature.type, feature.color));
    }
  }
  return annotations;
}

function pushOrf(orfs: Orf[], sequenceLength: number, scanStart: number, scanEnd: number, direction: 1 | -1, scanSequence: string) {
  const codingSequence = scanSequence.slice(scanStart, scanEnd);
  const protein = translateDna(codingSequence);
  if (protein.length < MIN_ORF_AA_LENGTH) return;
  const mapped =
    direction === 1
      ? { start: scanStart, end: scanEnd }
      : { start: sequenceLength - scanEnd, end: sequenceLength - scanStart };
  orfs.push({
    start: mapped.start,
    end: mapped.end,
    direction,
    codingStart: scanStart,
    codingEnd: scanEnd,
    protein,
  });
}

function findOrfs(sequence: string): Orf[] {
  if (sequence.length > MAX_SEQUENCE_LENGTH_FOR_ORFS) return [];
  const scanTargets = [
    { sequence, direction: 1 as const },
    { sequence: reverseComplement(sequence), direction: -1 as const },
  ];
  const orfs: Orf[] = [];
  for (const target of scanTargets) {
    for (let frame = 0; frame < 3; frame += 1) {
      const starts: number[] = [];
      for (let index = frame; index <= target.sequence.length - 3; index += 3) {
        const codon = target.sequence.slice(index, index + 3);
        if (codon === "ATG") starts.push(index);
        if (STOP_CODONS.has(codon)) {
          starts.forEach((start) => pushOrf(orfs, sequence.length, start, index + 3, target.direction, target.sequence));
          starts.length = 0;
        }
      }
      starts.forEach((start) => pushOrf(orfs, sequence.length, start, target.sequence.length, target.direction, target.sequence));
    }
  }
  return orfs.sort((a, b) => b.protein.length - a.protein.length || a.start - b.start);
}

function overlapFraction(a: Orf, selected: Orf) {
  const overlap = Math.max(0, Math.min(a.end, selected.end) - Math.max(a.start, selected.start));
  return overlap / Math.max(1, Math.min(a.end - a.start, selected.end - selected.start));
}

function chooseRepresentativeOrfs(orfs: Orf[]) {
  const selected: Orf[] = [];
  for (const orf of orfs) {
    if (selected.some((entry) => overlapFraction(orf, entry) > 0.65)) continue;
    selected.push(orf);
    if (selected.length >= 8) break;
  }
  return selected.sort((a, b) => a.start - b.start);
}

function mapAaRangeToDna(orf: Orf, aaStart: number, aaLength: number, sequenceLength: number) {
  const scanStart = orf.codingStart + aaStart * 3;
  const scanEnd = scanStart + aaLength * 3;
  if (orf.direction === 1) {
    return { start: scanStart, end: scanEnd };
  }
  return {
    start: sequenceLength - scanEnd,
    end: sequenceLength - scanStart,
  };
}

function detectProteinFeatures(sequence: string): SequenceAnnotation[] {
  const annotations: SequenceAnnotation[] = [];
  const orfs = chooseRepresentativeOrfs(findOrfs(sequence));

  orfs.forEach((orf, index) => {
    const marker = RESISTANCE_MARKERS.find((entry) => entry.motifs.every((motif) => orf.protein.includes(motif)));
    const proteinSignature = marker
      ? null
      : PROTEIN_SIGNATURES.find((entry) => entry.motifs.every((motif) => orf.protein.includes(motif)));
    const detectedProtein = marker ?? proteinSignature;
    annotations.push(
      makeAutoAnnotation(
        detectedProtein?.name ?? `Predicted CDS ${index + 1}`,
        orf.start,
        orf.end,
        orf.direction,
        "CDS",
        detectedProtein?.color ?? "#007aff",
        detectedProtein
          ? `${AUTO_DETECTED_NOTE} Signature motifs matched in translated ORF.`
          : `${AUTO_DETECTED_NOTE} Long ORF detected.`,
      ),
    );

    for (const tag of FUSION_TAG_PREFIXES) {
      const aaStart = orf.protein.slice(0, 80).indexOf(tag.aa);
      if (aaStart < 0) continue;
      const span = mapAaRangeToDna(orf, aaStart, tag.aa.length, sequence.length);
      annotations.push(makeAutoAnnotation(tag.name, span.start, span.end, orf.direction, "misc_feature", tag.color));
    }

    for (const tag of FIXED_TAGS) {
      const nTerminalWindow = orf.protein.slice(0, 80);
      const cTerminalStart = Math.max(0, orf.protein.length - 80);
      const cTerminalWindow = orf.protein.slice(cTerminalStart);
      const nStart = nTerminalWindow.indexOf(tag.aa);
      const cStart = cTerminalWindow.lastIndexOf(tag.aa);
      const aaStart = nStart >= 0 ? nStart : cStart >= 0 ? cTerminalStart + cStart : -1;
      if (aaStart < 0) continue;
      const span = mapAaRangeToDna(orf, aaStart, tag.aa.length, sequence.length);
      annotations.push(makeAutoAnnotation(tag.name, span.start, span.end, orf.direction, "misc_feature", tag.color));
    }

    const nHis = orf.protein.slice(0, 80).match(/H{6,}/);
    if (nHis?.index != null) {
      const span = mapAaRangeToDna(orf, nHis.index, nHis[0].length, sequence.length);
      annotations.push(makeAutoAnnotation(`His${nHis[0].length}-tag`, span.start, span.end, orf.direction, "misc_feature", "#a855f7"));
    }
    const cWindowStart = Math.max(0, orf.protein.length - 80);
    const cHisMatches = [...orf.protein.slice(cWindowStart).matchAll(/H{6,}/g)];
    const cHis = cHisMatches.at(-1);
    if (cHis?.index != null) {
      const span = mapAaRangeToDna(orf, cWindowStart + cHis.index, cHis[0].length, sequence.length);
      annotations.push(makeAutoAnnotation(`His${cHis[0].length}-tag`, span.start, span.end, orf.direction, "misc_feature", "#a855f7"));
    }
  });

  return annotations;
}

export function detectSequenceFeatures(
  sequence: string,
  options: AutoDetectOptions = {},
): SeqVizPayload["annotations"] {
  const normalizedSequence = normalizeDnaSequence(sequence);
  const includeProteinFeatures = options.includeProteinFeatures ?? true;
  if (!normalizedSequence) return [];
  return dedupeAnnotations([
    ...detectKnownDnaFeatures(normalizedSequence),
    ...(includeProteinFeatures ? detectProteinFeatures(normalizedSequence) : []),
  ]);
}

export function isAutoDetectedSequenceAnnotation(annotation: SequenceAnnotation) {
  return (
    typeof annotation.id === "string" && annotation.id.startsWith(`${AUTO_DETECTED_ID_PREFIX}:`)
  ) || annotation.notes?.includes(AUTO_DETECTED_NOTE);
}

export function stripAutoDetectedAnnotations(
  annotations: SeqVizPayload["annotations"],
): SeqVizPayload["annotations"] {
  return annotations.filter((annotation) => !isAutoDetectedSequenceAnnotation(annotation));
}

function isSameAnnotation(a: SequenceAnnotation, b: SequenceAnnotation) {
  return (
    a.start === b.start &&
    a.end === b.end &&
    (a.direction ?? 1) === (b.direction ?? 1) &&
    (a.name ?? "").trim().toLowerCase() === (b.name ?? "").trim().toLowerCase()
  );
}

function dedupeAnnotations(annotations: SeqVizPayload["annotations"]) {
  const next: SeqVizPayload["annotations"] = [];
  annotations.forEach((annotation) => {
    if (next.some((entry) => isSameAnnotation(entry, annotation))) return;
    next.push(annotation);
  });
  return next;
}

export function mergeAutoDetectedAnnotations(
  sequence: string,
  annotations: SeqVizPayload["annotations"],
  options: AutoDetectOptions = {},
): SeqVizPayload["annotations"] {
  const manualAnnotations = stripAutoDetectedAnnotations(annotations);
  const detectedAnnotations = detectSequenceFeatures(sequence, options).filter(
    (detected) => !manualAnnotations.some((manual) => isSameAnnotation(manual, detected)),
  );
  return [...manualAnnotations, ...detectedAnnotations];
}
