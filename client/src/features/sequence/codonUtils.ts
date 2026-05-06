import { CODON_TABLE } from "./sequenceAnalysisConstants";

export interface CodonUsageTable {
  name: string;
  organism: string;
  codons: Record<string, number>;
}

export const ECOLI_CODONS: CodonUsageTable = {
  name: "E. coli K12",
  organism: "Escherichia coli",
  codons: {
    TTT: 0.58, TTC: 0.42, TTA: 0.14, TTG: 0.13, CTT: 0.12, CTC: 0.10, CTA: 0.04, CTG: 0.47,
    ATT: 0.51, ATC: 0.42, ATA: 0.07, ATG: 1.0, GTT: 0.28, GTC: 0.20, GTA: 0.17, GTG: 0.35,
    TCT: 0.17, TCC: 0.15, TCA: 0.14, TCG: 0.14, CCT: 0.18, CCC: 0.13, CCA: 0.20, CCG: 0.49,
    ACT: 0.19, ACC: 0.40, ACA: 0.17, ACG: 0.25, GCT: 0.18, GCC: 0.26, GCA: 0.22, GCG: 0.34,
    TAT: 0.59, TAC: 0.41, TAA: 0.61, TAG: 0.09, CAT: 0.57, CAC: 0.43, CAA: 0.34, CAG: 0.66,
    AAT: 0.49, AAC: 0.51, AAA: 0.74, AAG: 0.26, GAT: 0.63, GAC: 0.37, GAA: 0.68, GAG: 0.32,
    TGT: 0.46, TGC: 0.54, TGA: 0.30, TGG: 1.0, CGT: 0.36, CGC: 0.36, CGA: 0.07, CGG: 0.11,
    AGT: 0.16, AGC: 0.25, AGA: 0.07, AGG: 0.04, GGT: 0.35, GGC: 0.37, GGA: 0.13, GGG: 0.15,
  },
};

export const HUMAN_CODONS: CodonUsageTable = {
  name: "Human",
  organism: "Homo sapiens",
  codons: {
    TTT: 0.45, TTC: 0.55, TTA: 0.07, TTG: 0.13, CTT: 0.13, CTC: 0.20, CTA: 0.07, CTG: 0.40,
    ATT: 0.36, ATC: 0.48, ATA: 0.16, ATG: 1.0, GTT: 0.18, GTC: 0.24, GTA: 0.12, GTG: 0.46,
    TCT: 0.18, TCC: 0.22, TCA: 0.15, TCG: 0.06, CCT: 0.29, CCC: 0.33, CCA: 0.28, CCG: 0.11,
    ACT: 0.24, ACC: 0.36, ACA: 0.28, ACG: 0.12, GCT: 0.27, GCC: 0.40, GCA: 0.23, GCG: 0.11,
    TAT: 0.43, TAC: 0.57, TAA: 0.28, TAG: 0.20, CAT: 0.41, CAC: 0.59, CAA: 0.25, CAG: 0.75,
    AAT: 0.46, AAC: 0.54, AAA: 0.42, AAG: 0.58, GAT: 0.46, GAC: 0.54, GAA: 0.42, GAG: 0.58,
    TGT: 0.45, TGC: 0.55, TGA: 0.52, TGG: 1.0, CGT: 0.08, CGC: 0.19, CGA: 0.11, CGG: 0.21,
    AGT: 0.15, AGC: 0.24, AGA: 0.20, AGG: 0.20, GGT: 0.16, GGC: 0.34, GGA: 0.25, GGG: 0.25,
  },
};

export const YEAST_CODONS: CodonUsageTable = {
  name: "S. cerevisiae",
  organism: "Saccharomyces cerevisiae",
  codons: {
    TTT: 0.59, TTC: 0.41, TTA: 0.28, TTG: 0.29, CTT: 0.13, CTC: 0.06, CTA: 0.14, CTG: 0.11,
    ATT: 0.46, ATC: 0.26, ATA: 0.27, ATG: 1.0, GTT: 0.39, GTC: 0.21, GTA: 0.21, GTG: 0.19,
    TCT: 0.26, TCC: 0.16, TCA: 0.21, TCG: 0.10, CCT: 0.31, CCC: 0.15, CCA: 0.42, CCG: 0.12,
    ACT: 0.35, ACC: 0.22, ACA: 0.30, ACG: 0.14, GCT: 0.38, GCC: 0.22, GCA: 0.29, GCG: 0.11,
    TAT: 0.56, TAC: 0.44, TAA: 0.47, TAG: 0.23, CAT: 0.64, CAC: 0.36, CAA: 0.69, CAG: 0.31,
    AAT: 0.59, AAC: 0.41, AAA: 0.58, AAG: 0.42, GAT: 0.65, GAC: 0.35, GAA: 0.70, GAG: 0.30,
    TGT: 0.63, TGC: 0.37, TGA: 0.30, TGG: 1.0, CGT: 0.14, CGC: 0.06, CGA: 0.07, CGG: 0.04,
    AGT: 0.16, AGC: 0.11, AGA: 0.48, AGG: 0.21, GGT: 0.47, GGC: 0.19, GGA: 0.22, GGG: 0.12,
  },
};

export const CODON_TABLES = [ECOLI_CODONS, HUMAN_CODONS, YEAST_CODONS];

function buildReverseTable(table: CodonUsageTable) {
  const reverse = new Map<string, Array<{ codon: string; freq: number }>>();
  Object.entries(table.codons).forEach(([codon, freq]) => {
    const aa = CODON_TABLE[codon];
    if (!aa) return;
    const list = reverse.get(aa) ?? [];
    list.push({ codon, freq });
    reverse.set(aa, list);
  });
  reverse.forEach((list) => list.sort((left, right) => right.freq - left.freq));
  return reverse;
}

export function optimizeCodons(dnaSequence: string, table: CodonUsageTable) {
  const seq = dnaSequence.toUpperCase();
  const reverse = buildReverseTable(table);
  const protein: string[] = [];
  const optimized: string[] = [];
  const rareCodons: Array<{ position: number; codon: string; aa: string; freq: number }> = [];
  let changedCodons = 0;
  let totalCodons = 0;
  let caiSum = 0;
  for (let index = 0; index + 2 < seq.length; index += 3) {
    const codon = seq.slice(index, index + 3);
    const aa = CODON_TABLE[codon] || "X";
    protein.push(aa);
    totalCodons += 1;
    const choices = reverse.get(aa);
    if (!choices?.length) {
      optimized.push(codon);
      continue;
    }
    const currentFreq = table.codons[codon] || 0;
    const maxFreq = choices[0].freq;
    if (currentFreq < 0.15) rareCodons.push({ position: index / 3, codon, aa, freq: currentFreq });
    caiSum += Math.log(currentFreq / maxFreq + 0.001);
    const newCodon = choices[0].codon;
    if (newCodon !== codon) changedCodons += 1;
    optimized.push(newCodon);
  }
  const optimizedDNA = optimized.join("");
  const gcCount = optimizedDNA.split("").filter((base) => base === "G" || base === "C").length;
  return {
    originalDNA: seq,
    optimizedDNA,
    protein: protein.join(""),
    cai: Math.exp(caiSum / Math.max(1, totalCodons)),
    gcContent: optimizedDNA.length ? gcCount / optimizedDNA.length : 0,
    rareCodons,
    changedCodons,
    totalCodons,
  };
}

export function analyzeCodonUsage(dnaSequence: string, table: CodonUsageTable) {
  const counts = new Map<string, number>();
  const seq = dnaSequence.toUpperCase();
  for (let index = 0; index + 2 < seq.length; index += 3) {
    const codon = seq.slice(index, index + 3);
    counts.set(codon, (counts.get(codon) || 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([codon, count]) => ({
      codon,
      aa: CODON_TABLE[codon] || "X",
      count,
      freq: table.codons[codon] || 0,
      isRare: (table.codons[codon] || 0) < 0.15,
    }))
    .sort((left, right) => left.aa.localeCompare(right.aa) || right.freq - left.freq);
}
