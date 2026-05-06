import type { SeqVizPayload } from "../../api";
import type { SequenceConstruct } from "./constructTypes";
import type {
  SequenceMoleculeType,
  SequenceSubstrateType,
  SequenceTopology,
} from "./substrateTypes";

type GenBankExportInput = {
  name: string;
  sequence: string;
  annotations?: SeqVizPayload["annotations"];
  substrateType?: SequenceSubstrateType;
  topology?: SequenceTopology;
  moleculeType?: SequenceMoleculeType;
  constructs?: SequenceConstruct[];
};

function chunkString(value: string, size: number) {
  const chunks: string[] = [];
  for (let index = 0; index < value.length; index += size) {
    chunks.push(value.slice(index, index + size));
  }
  return chunks;
}

function wrapGenBankLine(prefix: string, value: string, width = 79) {
  const normalized = value.trim();
  if (!normalized) return [prefix];
  const lines: string[] = [];
  let remaining = normalized;
  let nextPrefix = prefix;
  while (remaining.length) {
    const available = Math.max(8, width - nextPrefix.length);
    if (remaining.length <= available) {
      lines.push(`${nextPrefix}${remaining}`);
      break;
    }
    let cut = remaining.lastIndexOf(" ", available);
    if (cut < Math.max(0, Math.floor(available * 0.6))) {
      cut = available;
    }
    lines.push(`${nextPrefix}${remaining.slice(0, cut).trimEnd()}`);
    remaining = remaining.slice(cut).trimStart();
    nextPrefix = " ".repeat(prefix.length);
  }
  return lines;
}

function normalizeSequenceForExport(
  sequence: string,
  moleculeType: SequenceMoleculeType,
) {
  const normalized = sequence.toUpperCase();
  if (moleculeType === "RNA") {
    return normalized.replace(/[^AUGCRYSWKMBDHVN]/g, "");
  }
  if (moleculeType === "protein") {
    return normalized.replace(/[^A-Z*]/g, "");
  }
  return normalized.replace(/[^ATGCRYSWKMBDHVN]/g, "");
}

function inferFeatureKey(annotation: NonNullable<GenBankExportInput["annotations"]>[number]) {
  const type = (annotation.type ?? "").trim().toLowerCase();
  if (type === "cds") return "CDS";
  if (type === "gene") return "gene";
  if (type === "promoter") return "promoter";
  if (type === "terminator") return "terminator";
  if (type === "primer_bind") return "primer_bind";
  if (type === "misc_feature") return "misc_feature";
  return "misc_feature";
}

function formatFeatureLocation(start: number, end: number) {
  const safeStart = Math.max(1, Math.floor(start));
  const safeEnd = Math.max(safeStart, Math.floor(end));
  return `${safeStart}..${safeEnd}`;
}

function constructFeatureLabel(construct: SequenceConstruct, index: number) {
  return construct.label.trim() || `Construct ${index + 1}`;
}

function buildConstructFeatureLines(
  construct: SequenceConstruct,
  index: number,
  sequenceLength: number,
) {
  const prefix = "     misc_feature    ";
  const qualifierPrefix = "                     ";
  const bubbleLength =
    construct.type === "replication_fork"
      ? Math.max(1, construct.topStrand.length || sequenceLength || 1)
      : construct.bubble.end - construct.bubble.start;
  const start =
    construct.type === "replication_fork" ? 1 : construct.bubble.start + 1;
  const end =
    construct.type === "replication_fork"
      ? bubbleLength
      : construct.bubble.end;
  const note =
    construct.type === "transcription_bubble"
      ? `type=transcription_bubble; templateStrand=${construct.templateStrand}; direction=${construct.direction}; rnaStartInBubble=${construct.rnaStartInBubble}; rnaSequence=${construct.rnaSequence}`
      : construct.type === "mismatch_bubble"
        ? `type=mismatch_bubble; rnaStartInBubble=${construct.rnaStartInBubble ?? 0}; topOverride=${construct.topStrandOverride ?? ""}; bottomOverride=${construct.bottomStrandOverride ?? ""}; rnaSequence=${construct.rnaSequence ?? ""}`
        : `type=replication_fork; topStrandLength=${construct.topStrand.length}; bottomStrandLength=${construct.bottomStrand.length}; primers=${construct.primers.length}`;

  return [
    `${prefix}${formatFeatureLocation(start, end)}`,
    ...wrapGenBankLine(
      qualifierPrefix,
      `/label="${constructFeatureLabel(construct, index).replace(/"/g, "'")}"`
    ),
    ...wrapGenBankLine(
      qualifierPrefix,
      `/note="BenchOS seqforge construct; ${note.replace(/"/g, "'")}"`
    ),
  ];
}

export function buildGenBankFromSequence({
  name,
  sequence,
  annotations = [],
  substrateType = "linear_dna",
  topology = "linear",
  moleculeType = "dsDNA",
  constructs = [],
}: GenBankExportInput) {
  const normalizedName = (name.trim() || "Untitled sequence").slice(0, 16);
  const normalizedSequence = normalizeSequenceForExport(sequence, moleculeType);
  const sequenceLines = chunkString(normalizedSequence.toLowerCase(), 60).map((line, lineIndex) => {
    const parts = chunkString(line, 10).join(" ");
    return `${String(lineIndex * 60 + 1).padStart(9, " ")} ${parts}`;
  });
  const locusMolecule =
    moleculeType === "RNA" ? "RNA" : moleculeType === "protein" ? "AA" : "DNA";
  const featureLines = annotations.flatMap((annotation) => {
    const key = inferFeatureKey(annotation);
    const start = Math.min(annotation.start, annotation.end) + 1;
    const end = Math.max(annotation.start, annotation.end);
    const location = formatFeatureLocation(start, Math.max(start, end));
    const qualifierPrefix = "                     ";
    const lines = [`     ${key.padEnd(16, " ")}${location}`];
    if (annotation.name) {
      lines.push(
        ...wrapGenBankLine(
          qualifierPrefix,
          `/label="${annotation.name.replace(/"/g, "'")}"`
        ),
      );
    }
    const notes: string[] = [];
    if (annotation.type) notes.push(`type=${annotation.type}`);
    if (annotation.direction != null) notes.push(`direction=${annotation.direction}`);
    if (annotation.color) notes.push(`color=${annotation.color}`);
    if (annotation.primerSequence) notes.push(`primerSequence=${annotation.primerSequence}`);
    if (annotation.primer5) notes.push(`benchosPrimer5=${annotation.primer5}`);
    if (annotation.primer3) notes.push(`benchosPrimer3=${annotation.primer3}`);
    if (annotation.notes) notes.push(`notes=${annotation.notes}`);
    if (notes.length) {
      lines.push(
        ...wrapGenBankLine(
          qualifierPrefix,
          `/note="${notes.join("; ").replace(/"/g, "'")}"`
        ),
      );
    }
    return lines;
  });
  const constructLines = constructs.flatMap((construct, index) =>
    buildConstructFeatureLines(construct, index, normalizedSequence.length),
  );
  const commentLines = [
    ...wrapGenBankLine("COMMENT     ", "BenchOS sequence workspace export."),
    ...wrapGenBankLine("COMMENT     ", `substrateType=${substrateType}; topology=${topology}; moleculeType=${moleculeType}; annotations=${annotations.length}; constructs=${constructs.length}`),
  ];

  return [
    `LOCUS       ${normalizedName.padEnd(16, " ")} ${String(normalizedSequence.length).padStart(7, " ")} bp    ${locusMolecule.padEnd(6, " ")} ${topology.padEnd(8, " ")} SYN 17-APR-2026`,
    "DEFINITION  BenchOS sequence workspace export.",
    `ACCESSION   ${normalizedName.replace(/[^A-Za-z0-9]/g, "").toUpperCase() || "BENCHOSSEQ"}`,
    "VERSION     1.0",
    "KEYWORDS    .",
    "SOURCE      synthetic DNA construct",
    "  ORGANISM  synthetic DNA construct",
    "FEATURES             Location/Qualifiers",
    `     source          1..${Math.max(1, normalizedSequence.length)}`,
    '                     /organism="synthetic DNA construct"',
    ...featureLines,
    ...constructLines,
    ...commentLines,
    "ORIGIN",
    ...sequenceLines,
    "//",
  ].join("\n");
}
