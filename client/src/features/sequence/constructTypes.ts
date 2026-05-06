export type SequenceConstructType = "transcription_bubble" | "mismatch_bubble" | "replication_fork";

export type SequenceConstruct =
  | {
      id: string;
      type: "transcription_bubble";
      label: string;
      bubble: { start: number; end: number };
      templateStrand: 1 | -1;
      rnaSequence: string;
      rnaStartInBubble: number;
      direction: 1 | -1;
    }
  | {
      id: string;
      type: "mismatch_bubble";
      label: string;
      bubble: { start: number; end: number };
      topStrandOverride?: string;
      bottomStrandOverride?: string;
      rnaSequence?: string;
      rnaStartInBubble?: number;
    }
  | {
      id: string;
      type: "replication_fork";
      label: string;
      topStrand: string;
      bottomStrand: string;
      leadingColor?: string;
      laggingColor?: string;
      primers: Array<{
        sequence: string;
        strand: "leading" | "lagging";
        isRNA: boolean;
        renderStart?: number;
        color?: string;
      }>;
    };

export type ReplicationForkConstruct = Extract<SequenceConstruct, { type: "replication_fork" }>;
export type ReplicationForkPrimer = ReplicationForkConstruct["primers"][number];
export type ReplicationForkPrimerSelection = {
  sequence: string;
  strand: "leading" | "lagging";
  displayStart: number;
};

export function complementStrand(sequence: string) {
  const map: Record<string, string> = {
    A: "T",
    T: "A",
    G: "C",
    C: "G",
    U: "A",
  };
  return sequence
    .toUpperCase()
    .split("")
    .map((base) => map[base] || base)
    .join("");
}

export function buildPrimerComplement(targetSequence: string, isRNA: boolean) {
  const pairs: Record<string, string> = isRNA
    ? { A: "U", T: "A", G: "C", C: "G" }
    : { A: "T", T: "A", G: "C", C: "G" };
  return targetSequence
    .toUpperCase()
    .split("")
    .map((base) => pairs[base] || "")
    .join("");
}

export function getReplicationForkPrimerDisplaySequence(primer: ReplicationForkPrimer) {
  const primerSequence = primer.sequence.toUpperCase();
  return primer.strand === "leading" ? primerSequence.split("").reverse().join("") : primerSequence;
}

export function buildReplicationForkPrimerFromSelection(
  selection: ReplicationForkPrimerSelection,
  isRNA: boolean,
): ReplicationForkPrimer {
  const primerSequence = buildPrimerComplement(selection.sequence, isRNA);
  return {
    sequence:
      selection.strand === "leading"
        ? primerSequence.split("").reverse().join("")
        : primerSequence,
    strand: selection.strand,
    isRNA,
    renderStart: selection.displayStart,
  };
}

export function isReplicationForkPrimerComplementaryAtRenderStart(
  construct: ReplicationForkConstruct,
  primer: ReplicationForkPrimer,
) {
  const displaySequence = getReplicationForkPrimerDisplaySequence(primer);
  const targetSequence =
    primer.strand === "leading"
      ? construct.topStrand.toUpperCase()
      : construct.bottomStrand.toUpperCase().split("").reverse().join("");
  const renderStart = primer.renderStart ?? 0;
  const targetWindow = targetSequence.slice(renderStart, renderStart + displaySequence.length);
  return buildPrimerComplement(targetWindow, primer.isRNA) === displaySequence;
}

export function autoAlignRNA(templateStrand: string, rnaSequence: string) {
  const pairs: Record<string, string> = { U: "A", A: "T", G: "C", C: "G" };
  let bestOffset = 0;
  let bestCount = 0;
  for (let offset = -rnaSequence.length + 1; offset < templateStrand.length; offset += 1) {
    let count = 0;
    for (let index = 0; index < rnaSequence.length; index += 1) {
      const globalIndex = offset + index;
      if (globalIndex < 0 || globalIndex >= templateStrand.length) continue;
      if (templateStrand[globalIndex] === pairs[rnaSequence[index]]) count += 1;
    }
    if (count > bestCount) {
      bestCount = count;
      bestOffset = offset;
    }
  }
  return bestOffset;
}
