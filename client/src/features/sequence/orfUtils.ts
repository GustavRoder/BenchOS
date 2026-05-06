import { reverseComplement } from "./primerUtils";
import { CODON_TABLE } from "./sequenceAnalysisConstants";

export interface ORF {
  id: string;
  start: number;
  end: number;
  frame: number;
  strand: 1 | -1;
  length: number;
  protein: string;
  startCodon: string;
  stopCodon: string;
}

export interface ORFOptions {
  minLength: number;
  startCodons: string[];
  stopCodons: string[];
  includePartial: boolean;
}

export const DEFAULT_ORF_OPTIONS: ORFOptions = {
  minLength: 100,
  startCodons: ["ATG"],
  stopCodons: ["TAA", "TAG", "TGA"],
  includePartial: false,
};

let orfIdCounter = 0;

export function findORFs(sequence: string, options: Partial<ORFOptions> = {}) {
  const merged = { ...DEFAULT_ORF_OPTIONS, ...options };
  const seq = sequence.toUpperCase();
  const results: ORF[] = [];
  for (let frame = 0; frame < 3; frame += 1) {
    results.push(...findORFsInFrame(seq, frame, 1, merged));
  }
  const reverse = reverseComplement(seq);
  for (let frame = 0; frame < 3; frame += 1) {
    const reverseOrfs = findORFsInFrame(reverse, frame, -1, merged).map((orf) => ({
      ...orf,
      start: seq.length - orf.end,
      end: seq.length - orf.start,
      frame: frame + 3,
    }));
    results.push(...reverseOrfs);
  }
  return results.sort((left, right) => right.length - left.length);
}

function findORFsInFrame(sequence: string, frame: number, strand: 1 | -1, options: ORFOptions): ORF[] {
  const codons: string[] = [];
  const positions: number[] = [];
  for (let index = frame; index + 2 < sequence.length; index += 3) {
    codons.push(sequence.slice(index, index + 3));
    positions.push(index);
  }
  const results: ORF[] = [];
  let currentStart: number | null = null;
  let protein = "";
  for (let index = 0; index < codons.length; index += 1) {
    const codon = codons[index];
    if (options.stopCodons.includes(codon)) {
      if (currentStart != null) {
        const length = index - currentStart;
        if (length >= options.minLength) {
          results.push({
            id: `orf_${++orfIdCounter}`,
            start: positions[currentStart],
            end: positions[index] + 3,
            frame,
            strand,
            length,
            protein,
            startCodon: codons[currentStart],
            stopCodon: codon,
          });
        }
      }
      currentStart = null;
      protein = "";
      continue;
    }
    if (options.startCodons.includes(codon) && currentStart == null) {
      currentStart = index;
      protein = "M";
      continue;
    }
    if (currentStart != null) {
      protein += CODON_TABLE[codon] || "X";
    }
  }
  if (currentStart != null && options.includePartial) {
    const length = codons.length - currentStart;
    if (length >= options.minLength) {
      results.push({
        id: `orf_${++orfIdCounter}`,
        start: positions[currentStart],
        end: positions[codons.length - 1] + 3,
        frame,
        strand,
        length,
        protein,
        startCodon: codons[currentStart],
        stopCodon: "---",
      });
    }
  }
  return results;
}

export function translateRegion(sequence: string, start: number, end: number, strand: 1 | -1 = 1) {
  const template = strand === -1 ? reverseComplement(sequence.slice(start, end)) : sequence.slice(start, end);
  let protein = "";
  for (let index = 0; index + 2 < template.length; index += 3) {
    protein += CODON_TABLE[template.slice(index, index + 3).toUpperCase()] || "X";
  }
  return protein;
}
