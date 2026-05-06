import { normalizeDnaSequence } from "./primerUtils";
import type { SequenceConstruct } from "./constructTypes";
import type {
  SequenceMoleculeType,
  SequenceSubstrateType,
  SequenceTopology,
} from "./substrateTypes";
import type { RegistryItem } from "../../types";

export type SequenceMetadataState = {
  substrateType: SequenceSubstrateType;
  topology: SequenceTopology;
  moleculeType: SequenceMoleculeType;
  constructs: SequenceConstruct[];
};

function createConstructId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeRnaSequence(sequence: string) {
  return sequence.toUpperCase().replace(/[^AUGCRYSWKMBDHVN]/g, "");
}

function normalizeMaybePositiveInteger(value: unknown, fallback: number) {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.floor(value));
}

function normalizeMaybeHexColor(value: unknown) {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim();
  return /^#[0-9a-fA-F]{6}$/.test(normalized) ? normalized : undefined;
}

export function isConstructSubstrateType(substrateType: SequenceSubstrateType) {
  return (
    substrateType === "transcription_bubble" ||
    substrateType === "mismatch_bubble" ||
    substrateType === "replication_fork"
  );
}

export function defaultSequenceForSubstrate(substrateType: SequenceSubstrateType) {
  if (substrateType === "plasmid") return "ATGCGTACGTTAGCA";
  if (substrateType === "linear_dna") return "ATGCGTACGTTAGCA";
  if (substrateType === "pcr_product") return "ATGCGTACGTTAGCA";
  if (substrateType === "transcription_bubble") return "ATGCGTACGTTAGCAATGC";
  if (substrateType === "mismatch_bubble") return "ATGCGTACGTTAGCAATGC";
  return "ATGCGTACGTTAGCAATGCGT";
}

export function createConstructForSubstrate(
  substrateType: SequenceSubstrateType,
  sequence: string,
): SequenceConstruct | null {
  const safeSequence =
    normalizeDnaSequence(sequence) || defaultSequenceForSubstrate(substrateType);
  if (substrateType === "transcription_bubble") {
    return {
      id: createConstructId("construct"),
      type: "transcription_bubble",
      label: "Transcription bubble",
      bubble: { start: 4, end: Math.min(12, safeSequence.length) },
      templateStrand: -1,
      rnaSequence: "AUGC",
      rnaStartInBubble: 0,
      direction: 1,
    };
  }
  if (substrateType === "mismatch_bubble") {
    return {
      id: createConstructId("construct"),
      type: "mismatch_bubble",
      label: "Mismatch bubble",
      bubble: { start: 4, end: Math.min(12, safeSequence.length) },
      topStrandOverride: "TTAA",
      bottomStrandOverride: "CCGG",
      rnaSequence: "AUGC",
      rnaStartInBubble: 0,
    };
  }
  if (substrateType === "replication_fork") {
    return {
      id: createConstructId("construct"),
      type: "replication_fork",
      label: "Replication fork",
      topStrand: safeSequence,
      bottomStrand: "",
      leadingColor: "#0b6bcb",
      laggingColor: "#253b80",
      primers: [],
    };
  }
  return null;
}

export function buildConstructSeed(
  substrateType: SequenceSubstrateType,
  sequence: string,
): SequenceConstruct[] {
  const construct = createConstructForSubstrate(substrateType, sequence);
  return construct ? [construct] : [];
}

export function normalizeSequenceSubstrateType(
  value: unknown,
  fallback: SequenceSubstrateType,
): SequenceSubstrateType {
  return value === "plasmid" ||
    value === "linear_dna" ||
    value === "pcr_product" ||
    value === "transcription_bubble" ||
    value === "mismatch_bubble" ||
    value === "replication_fork"
    ? value
    : fallback;
}

export function normalizeSequenceTopology(
  value: unknown,
  fallback: SequenceTopology,
): SequenceTopology {
  return value === "linear" || value === "circular" ? value : fallback;
}

export function normalizeSequenceMoleculeType(
  value: unknown,
  fallback: SequenceMoleculeType,
): SequenceMoleculeType {
  return value === "dsDNA" ||
    value === "ssDNA" ||
    value === "RNA" ||
    value === "protein"
    ? value
    : fallback;
}

function normalizeBubbleRange(raw: unknown, sequenceLength: number) {
  const safeLength = Math.max(sequenceLength, 2);
  const fallbackEnd = Math.min(12, safeLength);
  const rawStart =
    typeof raw === "object" &&
    raw &&
    "start" in raw
      ? normalizeMaybePositiveInteger((raw as { start?: unknown }).start, 4)
      : 4;
  const rawEnd =
    typeof raw === "object" &&
    raw &&
    "end" in raw
      ? normalizeMaybePositiveInteger((raw as { end?: unknown }).end, fallbackEnd)
      : fallbackEnd;
  const start = Math.min(rawStart, Math.max(0, safeLength - 1));
  const end = Math.max(start + 1, Math.min(rawEnd, safeLength));
  return { start, end };
}

function normalizeConstruct(
  raw: unknown,
  substrateType: SequenceSubstrateType,
  sequence: string,
  index: number,
): SequenceConstruct | null {
  if (!raw || typeof raw !== "object") return null;
  const entry = raw as Record<string, unknown>;
  const safeSequence =
    normalizeDnaSequence(sequence) || defaultSequenceForSubstrate(substrateType);
  const bubble = normalizeBubbleRange(entry.bubble, safeSequence.length);
  const id =
    typeof entry.id === "string" && entry.id.trim()
      ? entry.id.trim()
      : createConstructId(`construct-${index + 1}`);
  const labelFallback =
    substrateType === "transcription_bubble"
      ? `Transcription bubble ${index + 1}`
      : substrateType === "mismatch_bubble"
        ? `Mismatch bubble ${index + 1}`
        : `Replication fork ${index + 1}`;
  const label =
    typeof entry.label === "string" && entry.label.trim()
      ? entry.label.trim()
      : labelFallback;

  if (substrateType === "transcription_bubble") {
    return {
      id,
      type: "transcription_bubble",
      label,
      bubble,
      templateStrand: entry.templateStrand === 1 ? 1 : -1,
      rnaSequence:
        normalizeRnaSequence(typeof entry.rnaSequence === "string" ? entry.rnaSequence : "") ||
        "AUGC",
      rnaStartInBubble: Math.min(
        bubble.end - bubble.start,
        normalizeMaybePositiveInteger(entry.rnaStartInBubble, 0),
      ),
      direction: entry.direction === -1 ? -1 : 1,
    };
  }

  if (substrateType === "mismatch_bubble") {
    return {
      id,
      type: "mismatch_bubble",
      label,
      bubble,
      topStrandOverride:
        normalizeDnaSequence(typeof entry.topStrandOverride === "string" ? entry.topStrandOverride : "").slice(
          0,
          bubble.end - bubble.start,
        ) || undefined,
      bottomStrandOverride:
        normalizeDnaSequence(typeof entry.bottomStrandOverride === "string" ? entry.bottomStrandOverride : "").slice(
          0,
          bubble.end - bubble.start,
        ) || undefined,
      rnaSequence:
        normalizeRnaSequence(typeof entry.rnaSequence === "string" ? entry.rnaSequence : "") || undefined,
      rnaStartInBubble: entry.rnaStartInBubble == null
        ? undefined
        : Math.min(
            bubble.end - bubble.start,
            normalizeMaybePositiveInteger(entry.rnaStartInBubble, 0),
          ),
    };
  }

  if (substrateType === "replication_fork") {
    const primers = Array.isArray(entry.primers)
      ? entry.primers
          .filter((primer): primer is Record<string, unknown> => Boolean(primer && typeof primer === "object"))
          .map((primer) => {
            const isRNA = primer.isRNA !== false;
            return {
              sequence:
                (isRNA
                  ? normalizeRnaSequence(typeof primer.sequence === "string" ? primer.sequence : "")
                  : normalizeDnaSequence(typeof primer.sequence === "string" ? primer.sequence : "")) || "",
              strand: (primer.strand === "lagging" ? "lagging" : "leading") as "leading" | "lagging",
              isRNA,
              renderStart:
                primer.renderStart == null
                  ? undefined
                  : normalizeMaybePositiveInteger(primer.renderStart, 0),
              color: normalizeMaybeHexColor(primer.color),
            };
          })
      : [];
    return {
      id,
      type: "replication_fork",
      label,
      topStrand:
        normalizeDnaSequence(typeof entry.topStrand === "string" ? entry.topStrand : "") ||
        safeSequence,
      bottomStrand: normalizeDnaSequence(typeof entry.bottomStrand === "string" ? entry.bottomStrand : ""),
      leadingColor: normalizeMaybeHexColor(entry.leadingColor) ?? "#0b6bcb",
      laggingColor: normalizeMaybeHexColor(entry.laggingColor) ?? "#253b80",
      primers,
    };
  }

  return null;
}

export function normalizeSequenceConstructs(
  raw: unknown,
  substrateType: SequenceSubstrateType,
  sequence: string,
): SequenceConstruct[] {
  if (!isConstructSubstrateType(substrateType)) return [];
  if (!Array.isArray(raw)) return buildConstructSeed(substrateType, sequence);
  const constructs = raw
    .map((entry, index) => normalizeConstruct(entry, substrateType, sequence, index))
    .filter((entry): entry is SequenceConstruct => Boolean(entry));
  return constructs.length ? constructs : buildConstructSeed(substrateType, sequence);
}

export function resolveSequenceMetadataState(
  metadata: RegistryItem["metadata"] | null | undefined,
  fallback: {
    substrateType: SequenceSubstrateType;
    topology: SequenceTopology;
    moleculeType: SequenceMoleculeType;
  },
  sequence: string,
): SequenceMetadataState {
  const substrateType = normalizeSequenceSubstrateType(
    metadata?.substrateType,
    fallback.substrateType,
  );
  const topology = normalizeSequenceTopology(
    metadata?.sequenceTopology,
    fallback.topology,
  );
  const moleculeType = normalizeSequenceMoleculeType(
    metadata?.sequenceMoleculeType,
    fallback.moleculeType,
  );
  return {
    substrateType,
    topology,
    moleculeType,
    constructs: normalizeSequenceConstructs(
      metadata?.sequenceConstructs,
      substrateType,
      sequence,
    ),
  };
}

export function getConstructValidationIssues(
  construct: SequenceConstruct,
  sequence: string,
) {
  const issues: string[] = [];
  if (construct.type === "transcription_bubble") {
    if (!sequence.length) issues.push("Transcription bubbles require a template sequence.");
    if (!construct.rnaSequence.length) issues.push("Transcription bubbles require an RNA transcript.");
    if (construct.rnaStartInBubble > construct.bubble.end - construct.bubble.start) {
      issues.push("RNA start must fall within the bubble.");
    }
    return issues;
  }
  if (construct.type === "mismatch_bubble") {
    const bubbleLength = construct.bubble.end - construct.bubble.start;
    if (!sequence.length) issues.push("Mismatch bubbles require a template sequence.");
    if (
      construct.topStrandOverride &&
      construct.topStrandOverride.length > bubbleLength
    ) {
      issues.push("Top override is longer than the bubble span.");
    }
    if (
      construct.bottomStrandOverride &&
      construct.bottomStrandOverride.length > bubbleLength
    ) {
      issues.push("Bottom override is longer than the bubble span.");
    }
    if (
      construct.rnaStartInBubble != null &&
      construct.rnaStartInBubble > bubbleLength
    ) {
      issues.push("RNA start must fall within the bubble.");
    }
    return issues;
  }
  if (!construct.topStrand.length) {
    issues.push("Replication forks require a top strand.");
  }
  if (!construct.bottomStrand.length) {
    issues.push("Replication forks should define a bottom strand to render the duplex arm.");
  }
  construct.primers.forEach((primer, index) => {
    if (!primer.sequence.length) {
      issues.push(`Primer ${index + 1} is empty.`);
    }
  });
  return issues;
}
