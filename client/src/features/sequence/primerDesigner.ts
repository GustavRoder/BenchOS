import { gcContent, reverseComplement } from "./primerUtils";

export type TmOptions = {
  primerConc?: number;
  saltConc?: number;
};

export type PrimerConstraints = {
  tmMin: number;
  tmMax: number;
  tmOptimal: number;
  lengthMin: number;
  lengthMax: number;
  gcMin: number;
  gcMax: number;
  maxHairpinDG: number;
  maxDimerDG: number;
  require3GC: boolean;
  productSizeMin?: number;
  productSizeMax?: number;
  tmOptions?: TmOptions;
};

export const DEFAULT_PRIMER_CONSTRAINTS: PrimerConstraints = {
  tmMin: 55,
  tmMax: 65,
  tmOptimal: 60,
  lengthMin: 18,
  lengthMax: 30,
  gcMin: 0.4,
  gcMax: 0.6,
  maxHairpinDG: -3.0,
  maxDimerDG: -5.0,
  require3GC: true,
  tmOptions: { primerConc: 250, saltConc: 50 },
};

export type PrimerCandidate = {
  sequence: string;
  start: number;
  end: number;
  strand: 1 | -1;
  tm: number;
  gc: number;
  hairpinDG: number;
  dimerDG: number;
  score: number;
  penalties: string[];
};

export type PrimerPairResult = {
  forward: PrimerCandidate;
  reverse: PrimerCandidate;
  productSize: number;
  tmDiff: number;
  score: number;
};

const NN_PARAMS: Record<string, { dH: number; dS: number }> = {
  AA: { dH: -7900, dS: -22.2 },
  AT: { dH: -7200, dS: -20.4 },
  AG: { dH: -7800, dS: -21.0 },
  AC: { dH: -8400, dS: -22.4 },
  TA: { dH: -7200, dS: -21.3 },
  TT: { dH: -7900, dS: -22.2 },
  TG: { dH: -8500, dS: -22.7 },
  TC: { dH: -8200, dS: -22.2 },
  GA: { dH: -8200, dS: -22.2 },
  GT: { dH: -8400, dS: -22.4 },
  GG: { dH: -8000, dS: -19.9 },
  GC: { dH: -9800, dS: -24.4 },
  CA: { dH: -8500, dS: -22.7 },
  CT: { dH: -7800, dS: -21.0 },
  CG: { dH: -10600, dS: -27.2 },
  CC: { dH: -8000, dS: -19.9 },
};

const INIT_GC = { dH: 100, dS: -2.8 };
const INIT_AT = { dH: 2300, dS: 4.1 };

export function calculateTm(sequence: string, options: TmOptions = {}): number {
  const { primerConc = 250, saltConc = 50 } = options;
  const normalized = sequence.toUpperCase();
  if (normalized.length < 2) return 0;

  let dH = 0;
  let dS = 0;
  const firstBase = normalized[0];
  const lastBase = normalized[normalized.length - 1];
  if (firstBase === "G" || firstBase === "C") {
    dH += INIT_GC.dH;
    dS += INIT_GC.dS;
  } else {
    dH += INIT_AT.dH;
    dS += INIT_AT.dS;
  }
  if (lastBase === "G" || lastBase === "C") {
    dH += INIT_GC.dH;
    dS += INIT_GC.dS;
  } else {
    dH += INIT_AT.dH;
    dS += INIT_AT.dS;
  }

  for (let index = 0; index < normalized.length - 1; index += 1) {
    const pair = normalized[index] + normalized[index + 1];
    const params = NN_PARAMS[pair];
    if (!params) continue;
    dH += params.dH;
    dS += params.dS;
  }

  const monovalent = saltConc / 1000;
  const saltCorrection = 16.6 * Math.log10(monovalent > 0 ? monovalent : 0.05);
  const R = 1.987;
  const primerConcM = primerConc * 1e-9;
  const tm = dH / (dS + R * Math.log(primerConcM / 4)) - 273.15 + saltCorrection;
  return Math.round(tm * 10) / 10;
}

export function hairpinDeltaG(sequence: string): number {
  const normalized = sequence.toUpperCase();
  let worst = 0;
  for (let left = 0; left < normalized.length - 3; left += 1) {
    for (let right = left + 4; right < normalized.length; right += 1) {
      if (!isComplement(normalized[left], normalized[right])) continue;
      let matchLength = 0;
      let offset = 0;
      while (
        left + offset < right - offset &&
        isComplement(normalized[left + offset], normalized[right - offset])
      ) {
        matchLength += 1;
        offset += 1;
      }
      if (matchLength >= 3) {
        const dG = -matchLength * 1.5;
        if (dG < worst) worst = dG;
      }
    }
  }
  return worst;
}

export function homodimerDeltaG(sequence: string): number {
  const normalized = sequence.toUpperCase();
  const rc = reverseComplement(normalized);
  let worst = 0;
  for (let offset = -(normalized.length - 3); offset < normalized.length - 2; offset += 1) {
    let matches = 0;
    for (let index = 0; index < normalized.length; index += 1) {
      const rcIndex = index + offset;
      if (rcIndex >= 0 && rcIndex < rc.length && normalized[index] === rc[rcIndex]) {
        matches += 1;
      }
    }
    if (matches >= 4) {
      const dG = -matches * 1.3;
      if (dG < worst) worst = dG;
    }
  }
  return worst;
}

function isComplement(a: string, b: string): boolean {
  return (
    (a === "A" && b === "T") ||
    (a === "T" && b === "A") ||
    (a === "G" && b === "C") ||
    (a === "C" && b === "G")
  );
}

export function scorePrimer(sequence: string, constraints: PrimerConstraints) {
  const penalties: string[] = [];
  let score = 100;
  const tm = calculateTm(sequence, constraints.tmOptions);
  const gc = gcContent(sequence);
  const hpDG = hairpinDeltaG(sequence);
  const dimDG = homodimerDeltaG(sequence);

  if (tm < constraints.tmMin) {
    score -= (constraints.tmMin - tm) * 5;
    penalties.push(`Tm too low (${tm.toFixed(1)} C)`);
  } else if (tm > constraints.tmMax) {
    score -= (tm - constraints.tmMax) * 5;
    penalties.push(`Tm too high (${tm.toFixed(1)} C)`);
  } else {
    score -= Math.abs(tm - constraints.tmOptimal);
  }

  if (gc < constraints.gcMin) {
    score -= (constraints.gcMin - gc) * 50;
    penalties.push(`GC too low (${(gc * 100).toFixed(0)}%)`);
  } else if (gc > constraints.gcMax) {
    score -= (gc - constraints.gcMax) * 50;
    penalties.push(`GC too high (${(gc * 100).toFixed(0)}%)`);
  }

  const idealLength = (constraints.lengthMin + constraints.lengthMax) / 2;
  score -= Math.abs(sequence.length - idealLength) * 0.5;

  if (constraints.require3GC) {
    const gcClamp = (sequence.slice(-2).toUpperCase().match(/[GC]/g) || []).length;
    if (gcClamp === 0) {
      score -= 10;
      penalties.push("No 3' GC clamp");
    }
  }

  if (hpDG < constraints.maxHairpinDG) {
    score -= Math.abs(hpDG - constraints.maxHairpinDG) * 5;
    penalties.push(`Hairpin dG ${hpDG.toFixed(1)}`);
  }
  if (dimDG < constraints.maxDimerDG) {
    score -= Math.abs(dimDG - constraints.maxDimerDG) * 3;
    penalties.push(`Dimer dG ${dimDG.toFixed(1)}`);
  }
  if (/(.)\1{3,}/.test(sequence.toUpperCase())) {
    score -= 10;
    penalties.push("Homopolymer run >= 4");
  }

  return { score: Math.max(0, score), penalties, tm, gc, hpDG, dimDG };
}

export function designPrimerPairs(
  templateSequence: string,
  targetStart: number,
  targetEnd: number,
  constraints: PrimerConstraints = DEFAULT_PRIMER_CONSTRAINTS
) {
  const normalized = templateSequence.toUpperCase();
  const forwardCandidates: PrimerCandidate[] = [];
  const reverseCandidates: PrimerCandidate[] = [];
  const results: PrimerPairResult[] = [];
  const forwardSearchStart = Math.max(0, targetStart - 200);
  const reverseSearchEnd = Math.min(normalized.length, targetEnd + 200);

  for (let start = forwardSearchStart; start <= targetStart; start += 1) {
    for (let length = constraints.lengthMin; length <= constraints.lengthMax; length += 1) {
      const end = start + length;
      if (end > normalized.length) break;
      const candidateSequence = normalized.slice(start, end);
      const scored = scorePrimer(candidateSequence, constraints);
      if (scored.score <= 50) continue;
      forwardCandidates.push({
        sequence: candidateSequence,
        start,
        end,
        strand: 1,
        tm: scored.tm,
        gc: scored.gc,
        hairpinDG: scored.hpDG,
        dimerDG: scored.dimDG,
        score: scored.score,
        penalties: scored.penalties,
      });
    }
  }

  for (let end = targetEnd; end <= reverseSearchEnd; end += 1) {
    for (let length = constraints.lengthMin; length <= constraints.lengthMax; length += 1) {
      const start = end - length;
      if (start < 0) continue;
      const primerSequence = reverseComplement(normalized.slice(start, end));
      const scored = scorePrimer(primerSequence, constraints);
      if (scored.score <= 50) continue;
      reverseCandidates.push({
        sequence: primerSequence,
        start,
        end,
        strand: -1,
        tm: scored.tm,
        gc: scored.gc,
        hairpinDG: scored.hpDG,
        dimerDG: scored.dimDG,
        score: scored.score,
        penalties: scored.penalties,
      });
    }
  }

  const topForward = forwardCandidates.sort((a, b) => b.score - a.score).slice(0, 20);
  const topReverse = reverseCandidates.sort((a, b) => b.score - a.score).slice(0, 20);

  for (const forward of topForward) {
    for (const reverse of topReverse) {
      const productSize = reverse.end - forward.start;
      if (productSize < 50) continue;
      if (constraints.productSizeMin && productSize < constraints.productSizeMin) continue;
      if (constraints.productSizeMax && productSize > constraints.productSizeMax) continue;
      const tmDiff = Math.abs(forward.tm - reverse.tm);
      const score = Math.max(0, (forward.score + reverse.score) / 2 - tmDiff * 3);
      results.push({ forward, reverse, productSize, tmDiff, score });
    }
  }

  return results.sort((a, b) => b.score - a.score).slice(0, 10);
}

export function designSequencingPrimers(
  templateSequence: string,
  spacing = 700,
  constraints: PrimerConstraints = DEFAULT_PRIMER_CONSTRAINTS
) {
  const normalized = templateSequence.toUpperCase();
  const primers: PrimerCandidate[] = [];

  for (let position = 0; position < normalized.length; position += spacing) {
    let bestCandidate: PrimerCandidate | null = null;
    for (let length = constraints.lengthMin; length <= constraints.lengthMax; length += 1) {
      if (position + length > normalized.length) break;
      const candidateSequence = normalized.slice(position, position + length);
      const scored = scorePrimer(candidateSequence, constraints);
      if (!bestCandidate || scored.score > bestCandidate.score) {
        bestCandidate = {
          sequence: candidateSequence,
          start: position,
          end: position + length,
          strand: 1,
          tm: scored.tm,
          gc: scored.gc,
          hairpinDG: scored.hpDG,
          dimerDG: scored.dimDG,
          score: scored.score,
          penalties: scored.penalties,
        };
      }
    }
    if (bestCandidate) primers.push(bestCandidate);
  }

  return primers;
}
