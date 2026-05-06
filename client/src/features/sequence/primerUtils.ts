export function complement(base: string): string {
  const normalized = base.toUpperCase();
  if (normalized === "A") return "T";
  if (normalized === "T") return "A";
  if (normalized === "G") return "C";
  if (normalized === "C") return "G";
  return normalized;
}

export function reverseComplement(sequence: string): string {
  return sequence
    .split("")
    .reverse()
    .map(complement)
    .join("");
}

export function gcContent(sequence: string): number {
  if (!sequence.length) return 0;
  const normalized = sequence.toUpperCase();
  let gc = 0;
  for (let index = 0; index < normalized.length; index += 1) {
    if (normalized[index] === "G" || normalized[index] === "C") gc += 1;
  }
  return gc / normalized.length;
}

export function normalizeDnaSequence(sequence: string): string {
  return sequence.toUpperCase().replace(/[^ATGCRYSWKMBDHVN]/g, "");
}
