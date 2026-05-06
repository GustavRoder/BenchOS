export function computeAbs01Percent(epsilon: number | null, mw: number | null): number | null {
  if (epsilon == null || mw == null || !Number.isFinite(epsilon) || !Number.isFinite(mw) || mw <= 0) {
    return null;
  }
  return (epsilon / mw) * 10;
}
