import { describe, expect, it } from 'vitest'
import { latestSolvedRun, runLabel } from '../../../renderer/store/useWorkbenchStore'
import type { RunRecord } from '../../../renderer/lib/api'

const run = (id: string, status: RunRecord['status'], kind?: 'mesh'): RunRecord => ({ id, startedAt: '2026-12-07T00:00:00Z', status, exits: [], ...(kind ? { kind } : {}) })

// Newest first, as GET /runs returns them.
const runs = [run('e', 'success', 'mesh'), run('d', 'success'), run('c', 'failed', 'mesh'), run('b', 'failed'), run('a', 'success', 'mesh')]

describe('run labels', () => {
  it('numbers mesh-only runs apart from simulation runs', () => {
    expect(runs.map((r) => runLabel(runs, r))).toEqual(['Mesh 3', 'Run 2', 'Mesh 2', 'Run 1', 'Mesh 1'])
  })

  it('never treats a mesh-only run as solved results', () => {
    expect(latestSolvedRun(runs)?.id).toBe('d')
    expect(latestSolvedRun([run('m', 'success', 'mesh')])).toBeUndefined()
  })
})
