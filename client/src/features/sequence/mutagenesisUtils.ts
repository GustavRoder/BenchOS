import { calculateTm } from "./primerDesigner";
import { reverseComplement } from "./primerUtils";
import { DESIGNED_PRIMER_COLORS } from "./sequenceAnalysisConstants";

export type MutationType = "substitution" | "insertion" | "deletion";
export type MutagenesisMethod = "quikchange" | "q5_sdm" | "overlap_extension";

export interface Mutation {
  type: MutationType;
  position: number;
  originalBases: string;
  newBases: string;
}

export interface MutagenesisPrimer {
  name: string;
  sequence: string;
  bindingRegion: string;
  mutationRegion: string;
  tm: number;
  tmFull: number;
  strand: 1 | -1;
  description: string;
  start: number;
  end: number;
  color?: string;
}

export interface MutagenesisResult {
  mutantSequence: string;
  primers: MutagenesisPrimer[];
  method: MutagenesisMethod;
  report: string;
}

function applyMutation(sequence: string, mutation: Mutation) {
  switch (mutation.type) {
    case "substitution":
      return sequence.slice(0, mutation.position) + mutation.newBases + sequence.slice(mutation.position + mutation.originalBases.length);
    case "insertion":
      return sequence.slice(0, mutation.position) + mutation.newBases + sequence.slice(mutation.position);
    case "deletion":
      return sequence.slice(0, mutation.position) + sequence.slice(mutation.position + mutation.originalBases.length);
  }
}

function findBindingLengthForTm(sequence: string, position: number, direction: "forward" | "reverse", targetTm: number) {
  for (let length = 18; length <= 30; length += 1) {
    const candidate = direction === "forward" ? sequence.slice(position, position + length) : sequence.slice(position - length, position);
    if (candidate.length < Math.min(18, length)) break;
    if (calculateTm(candidate) >= targetTm) return candidate.length;
  }
  return 22;
}

export function designMutagenesis(sequence: string, title: string, mutation: Mutation, method: MutagenesisMethod): MutagenesisResult {
  const template = sequence.toUpperCase();
  const mutantSequence = applyMutation(template, mutation).toUpperCase();
  const pos = mutation.position;
  const mutEnd = pos + mutation.newBases.length;
  if (method === "q5_sdm") {
    const forwardBindingLength = findBindingLengthForTm(mutantSequence, mutEnd, "forward", 62);
    const reverseBindingLength = findBindingLengthForTm(template, pos, "reverse", 62);
    const forwardBinding = mutantSequence.slice(mutEnd, mutEnd + forwardBindingLength);
    const reverseStart = Math.max(0, pos - reverseBindingLength);
    const reverseBinding = template.slice(reverseStart, pos);
    const primers: MutagenesisPrimer[] = [
      {
        name: `${title}_Q5_F`,
        sequence: mutation.newBases + forwardBinding,
        bindingRegion: forwardBinding,
        mutationRegion: mutation.newBases,
        tm: calculateTm(forwardBinding),
        tmFull: calculateTm(mutation.newBases + forwardBinding),
        strand: 1,
        description: "Q5 SDM forward",
        start: pos,
        end: Math.min(template.length, mutEnd + forwardBindingLength),
        color: DESIGNED_PRIMER_COLORS.mutagenesis,
      },
      {
        name: `${title}_Q5_R`,
        sequence: reverseComplement(reverseBinding),
        bindingRegion: reverseBinding,
        mutationRegion: "",
        tm: calculateTm(reverseBinding),
        tmFull: calculateTm(reverseComplement(reverseBinding)),
        strand: -1,
        description: "Q5 SDM reverse",
        start: reverseStart,
        end: pos,
        color: DESIGNED_PRIMER_COLORS.mutagenesis,
      },
    ];
    return {
      mutantSequence,
      primers,
      method,
      report: `Q5 SDM for ${title}: ${mutation.type} at ${mutation.position + 1}.`,
    };
  }
  const flank = 15;
  const primerStart = Math.max(0, pos - flank);
  const primerEnd = Math.min(mutantSequence.length, mutEnd + flank);
  const forwardSequence = mutantSequence.slice(primerStart, primerEnd);
  const reverseSequence = reverseComplement(forwardSequence);
  if (method === "quikchange") {
    const primers: MutagenesisPrimer[] = [
      {
        name: `${title}_QC_F`,
        sequence: forwardSequence,
        bindingRegion: mutantSequence.slice(primerStart, pos) + mutantSequence.slice(mutEnd, primerEnd),
        mutationRegion: mutation.newBases,
        tm: calculateTm(mutantSequence.slice(primerStart, pos) + mutantSequence.slice(mutEnd, primerEnd)),
        tmFull: calculateTm(forwardSequence),
        strand: 1,
        description: "QuikChange forward",
        start: primerStart,
        end: primerEnd,
        color: DESIGNED_PRIMER_COLORS.mutagenesis,
      },
      {
        name: `${title}_QC_R`,
        sequence: reverseSequence,
        bindingRegion: reverseComplement(mutantSequence.slice(primerStart, pos) + mutantSequence.slice(mutEnd, primerEnd)),
        mutationRegion: reverseComplement(mutation.newBases),
        tm: calculateTm(mutantSequence.slice(primerStart, pos) + mutantSequence.slice(mutEnd, primerEnd)),
        tmFull: calculateTm(reverseSequence),
        strand: -1,
        description: "QuikChange reverse",
        start: primerStart,
        end: primerEnd,
        color: DESIGNED_PRIMER_COLORS.mutagenesis,
      },
    ];
    return {
      mutantSequence,
      primers,
      method,
      report: `QuikChange mutagenesis for ${title}: ${mutation.type} at ${mutation.position + 1}.`,
    };
  }
  const innerFlank = 15;
  const outerDistance = 200;
  const f1Start = Math.max(0, pos - outerDistance);
  const f1Length = findBindingLengthForTm(template, f1Start, "forward", 60);
  const r2End = Math.min(template.length, mutEnd + outerDistance);
  const r2Length = findBindingLengthForTm(template, r2End, "reverse", 60);
  const f1 = template.slice(f1Start, f1Start + f1Length);
  const r1 = reverseComplement(template.slice(Math.max(0, pos - innerFlank), pos));
  const f2 = mutation.newBases + mutantSequence.slice(mutEnd, mutEnd + innerFlank);
  const r2 = reverseComplement(template.slice(r2End - r2Length, r2End));
  const primers: MutagenesisPrimer[] = [
    { name: `${title}_OE_F1`, sequence: f1, bindingRegion: f1, mutationRegion: "", tm: calculateTm(f1), tmFull: calculateTm(f1), strand: 1, description: "Outer forward", start: f1Start, end: f1Start + f1Length, color: DESIGNED_PRIMER_COLORS.mutagenesis },
    { name: `${title}_OE_R1`, sequence: reverseComplement(mutation.newBases) + r1, bindingRegion: r1, mutationRegion: reverseComplement(mutation.newBases), tm: calculateTm(r1), tmFull: calculateTm(reverseComplement(mutation.newBases) + r1), strand: -1, description: "Inner reverse", start: Math.max(0, pos - innerFlank), end: pos, color: DESIGNED_PRIMER_COLORS.mutagenesis },
    { name: `${title}_OE_F2`, sequence: f2, bindingRegion: mutantSequence.slice(mutEnd, mutEnd + innerFlank), mutationRegion: mutation.newBases, tm: calculateTm(mutantSequence.slice(mutEnd, mutEnd + innerFlank)), tmFull: calculateTm(f2), strand: 1, description: "Inner forward", start: pos, end: Math.min(mutantSequence.length, mutEnd + innerFlank), color: DESIGNED_PRIMER_COLORS.mutagenesis },
    { name: `${title}_OE_R2`, sequence: r2, bindingRegion: r2, mutationRegion: "", tm: calculateTm(r2), tmFull: calculateTm(r2), strand: -1, description: "Outer reverse", start: r2End - r2Length, end: r2End, color: DESIGNED_PRIMER_COLORS.mutagenesis },
  ];
  return {
    mutantSequence,
    primers,
    method,
    report: `Overlap extension mutagenesis for ${title}: ${mutation.type} at ${mutation.position + 1}.`,
  };
}
