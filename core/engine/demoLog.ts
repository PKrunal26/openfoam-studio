/**
 * A synthetic but well-formed solver log: the same lines a real transient
 * incompressible run prints, with residuals that fall smoothly. Deterministic,
 * so tests and screenshots repeat exactly.
 */
export function demoSolverLog({ startTime, endTime, steps }: { startTime: number; endTime: number; steps: number }): string[] {
  const lines = ['Starting time loop', '']
  const fmt = (v: number) => v.toExponential(5)
  for (let i = 1; i <= steps; i++) {
    const t = startTime + ((endTime - startTime) * i) / steps
    const decay = (rate: number, phase: number) => Math.exp((-rate * i) / steps) * (1 + 0.15 * Math.sin(i * 1.7 + phase))
    const ux = decay(5.5, 0), uy = 0.8 * decay(5.2, 1), p = decay(4.6, 2)
    lines.push(
      `Time = ${Number(t.toPrecision(6))}`,
      '',
      `smoothSolver:  Solving for Ux, Initial residual = ${fmt(ux)}, Final residual = ${fmt(ux * 0.004)}, No Iterations 4`,
      `smoothSolver:  Solving for Uy, Initial residual = ${fmt(uy)}, Final residual = ${fmt(uy * 0.004)}, No Iterations 4`,
      `DICPCG:  Solving for p, Initial residual = ${fmt(p)}, Final residual = ${fmt(p * 0.001)}, No Iterations 22`,
      `time step continuity errors : sum local = ${fmt(1e-8 * decay(3, 0))}, global = ${fmt(2e-19)}, cumulative = ${fmt(4e-18)}`,
      `ExecutionTime = ${(i * 0.02).toFixed(2)} s  ClockTime = ${Math.ceil(i * 0.02)} s`,
      '',
    )
  }
  lines.push('End', '')
  return lines
}
