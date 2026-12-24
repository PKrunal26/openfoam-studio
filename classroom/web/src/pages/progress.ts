/** How a student's work on one lesson is marked in the instructor's table. */
export type ProgressTone = 'solved' | 'unsolved' | 'open'

export function progressTone({ runs, succeeded }: { runs: number; succeeded: number }): ProgressTone {
  if (runs === 0) return 'open'
  return succeeded > 0 ? 'solved' : 'unsolved'
}
