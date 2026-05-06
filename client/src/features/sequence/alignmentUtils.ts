export interface AlignmentParams {
  match: number;
  mismatch: number;
  gapOpen: number;
  gapExtend: number;
}

export interface AlignmentResult {
  alignedSeq1: string;
  alignedSeq2: string;
  score: number;
  identity: number;
  gaps: number;
  mismatches: number;
  length: number;
  startSeq1: number;
  startSeq2: number;
  markup: string;
}

export interface FormattedAlignmentRow {
  seq1: string;
  seq2: string;
  markup: string;
  seq1Start: number | null;
  seq1End: number | null;
  seq2Start: number | null;
  seq2End: number | null;
}

export const DEFAULT_DNA_PARAMS: AlignmentParams = {
  match: 2,
  mismatch: -1,
  gapOpen: -5,
  gapExtend: -1,
};

function smithWatermanCore(seq1: string, seq2: string, params: AlignmentParams, local: boolean): AlignmentResult {
  const m = seq1.length;
  const n = seq2.length;
  const H = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  const E = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  const F = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  if (!local) {
    for (let i = 1; i <= m; i += 1) H[i][0] = params.gapOpen + i * params.gapExtend;
    for (let j = 1; j <= n; j += 1) H[0][j] = params.gapOpen + j * params.gapExtend;
  }
  let maxScore = 0;
  let maxI = 0;
  let maxJ = 0;
  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const matchScore = seq1[i - 1] === seq2[j - 1] ? params.match : params.mismatch;
      E[i][j] = Math.max(H[i][j - 1] + params.gapOpen + params.gapExtend, E[i][j - 1] + params.gapExtend);
      F[i][j] = Math.max(H[i - 1][j] + params.gapOpen + params.gapExtend, F[i - 1][j] + params.gapExtend);
      H[i][j] = Math.max(H[i - 1][j - 1] + matchScore, E[i][j], F[i][j]);
      if (local) {
        H[i][j] = Math.max(H[i][j], 0);
        E[i][j] = Math.max(E[i][j], 0);
        F[i][j] = Math.max(F[i][j], 0);
      }
      if (H[i][j] > maxScore) {
        maxScore = H[i][j];
        maxI = i;
        maxJ = j;
      }
    }
  }
  return tracebackSW(seq1, seq2, H, E, F, params, local ? maxI : m, local ? maxJ : n, local);
}

function tracebackSW(
  seq1: string,
  seq2: string,
  H: number[][],
  E: number[][],
  F: number[][],
  params: AlignmentParams,
  startI: number,
  startJ: number,
  local: boolean
): AlignmentResult {
  const aligned1: string[] = [];
  const aligned2: string[] = [];
  const markup: string[] = [];
  let i = startI;
  let j = startJ;
  let matches = 0;
  let mismatches = 0;
  let gaps = 0;
  while (i > 0 || j > 0) {
    if (local && H[i][j] === 0) break;
    if (i > 0 && j > 0) {
      const matchScore = seq1[i - 1] === seq2[j - 1] ? params.match : params.mismatch;
      if (H[i][j] === H[i - 1][j - 1] + matchScore) {
        aligned1.unshift(seq1[i - 1]);
        aligned2.unshift(seq2[j - 1]);
        if (seq1[i - 1] === seq2[j - 1]) {
          markup.unshift("|");
          matches += 1;
        } else {
          markup.unshift(".");
          mismatches += 1;
        }
        i -= 1;
        j -= 1;
        continue;
      }
    }
    if (j > 0 && H[i][j] === E[i][j]) {
      aligned1.unshift("-");
      aligned2.unshift(seq2[j - 1]);
      markup.unshift(" ");
      gaps += 1;
      j -= 1;
      continue;
    }
    if (i > 0 && (H[i][j] === F[i][j] || j === 0)) {
      aligned1.unshift(seq1[i - 1]);
      aligned2.unshift("-");
      markup.unshift(" ");
      gaps += 1;
      i -= 1;
      continue;
    }
    break;
  }
  const length = aligned1.length;
  return {
    alignedSeq1: aligned1.join(""),
    alignedSeq2: aligned2.join(""),
    score: H[startI][startJ],
    identity: length > 0 ? matches / length : 0,
    gaps,
    mismatches,
    length,
    startSeq1: i,
    startSeq2: j,
    markup: markup.join(""),
  };
}

export function needlemanWunsch(seq1: string, seq2: string, params: AlignmentParams = DEFAULT_DNA_PARAMS) {
  return smithWatermanCore(seq1.toUpperCase(), seq2.toUpperCase(), params, false);
}

export function smithWaterman(seq1: string, seq2: string, params: AlignmentParams = DEFAULT_DNA_PARAMS) {
  return smithWatermanCore(seq1.toUpperCase(), seq2.toUpperCase(), params, true);
}

export function formatAlignmentRows(result: AlignmentResult, lineWidth = 100) {
  const rows: FormattedAlignmentRow[] = [];
  let seq1Cursor = result.startSeq1;
  let seq2Cursor = result.startSeq2;
  for (let index = 0; index < result.length; index += lineWidth) {
    const end = Math.min(index + lineWidth, result.length);
    const seq1 = result.alignedSeq1.slice(index, end);
    const seq2 = result.alignedSeq2.slice(index, end);
    const markup = result.markup.slice(index, end);
    const seq1Bases = seq1.replace(/-/g, "").length;
    const seq2Bases = seq2.replace(/-/g, "").length;
    rows.push({
      seq1,
      seq2,
      markup,
      seq1Start: seq1Bases > 0 ? seq1Cursor + 1 : null,
      seq1End: seq1Bases > 0 ? seq1Cursor + seq1Bases : null,
      seq2Start: seq2Bases > 0 ? seq2Cursor + 1 : null,
      seq2End: seq2Bases > 0 ? seq2Cursor + seq2Bases : null,
    });
    seq1Cursor += seq1Bases;
    seq2Cursor += seq2Bases;
  }
  return rows;
}
