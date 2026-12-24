/**
 * Solvers leave noise such as -3e-19 where a bounded field should be exactly
 * zero. Judged against the size of the field itself, so small fields keep
 * their real values.
 */
export function snapToZero(value: number, [lo, hi]: readonly [number, number]): number {
  return Math.abs(value) < Math.max(Math.abs(lo), Math.abs(hi)) * 1e-6 ? 0 : value
}
