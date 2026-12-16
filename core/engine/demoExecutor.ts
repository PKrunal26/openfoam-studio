import fs from 'node:fs'
import path from 'node:path'
import { demoSolverLog } from './demoLog.js'
import type { CommandExecutor } from './engine.js'

const SOLVERS = new Set(['foamRun', 'icoFoam', 'simpleFoam', 'pimpleFoam'])

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(signal.reason); return }
    if (ms <= 0) { resolve(); return }
    const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve() }, ms)
    const onAbort = () => { clearTimeout(timer); reject(signal!.reason) }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function controlValue(controlDict: string, key: string, fallback: number): number {
  const match = new RegExp(`^\\s*${key}\\s+([^;\\s]+)\\s*;`, 'm').exec(controlDict)
  const value = Number(match?.[1])
  return Number.isFinite(value) ? value : fallback
}

/** Copy the initial fields into a written time directory, as a solver would. */
function writeTime(caseDir: string, time: number) {
  const name = String(Number(time.toPrecision(6)))
  const target = path.join(caseDir, name)
  fs.mkdirSync(target, { recursive: true })
  const initial = path.join(caseDir, '0')
  for (const file of fs.readdirSync(initial)) {
    const text = fs.readFileSync(path.join(initial, file), 'utf8')
    fs.writeFileSync(path.join(target, file), text.replace(/location\s+"0";/, `location    "${name}";`))
  }
}

/**
 * Executes OpenFOAM commands without OpenFOAM: canned mesh output, a solver
 * log replayed step by step (so progress and residual plots animate), and the
 * recorded cavity results from `referenceDir` for the Results tab.
 */
export function createDemoExecutor({ referenceDir, stepDelayMs = 75, steps = 80 }: {
  referenceDir: string; stepDelayMs?: number; steps?: number
}): CommandExecutor {
  return async ({ command, caseDir, signal, onLine }) => {
    const emit = async (lines: string[], delay = 0) => {
      for (const line of lines) { onLine(line) }
      await sleep(delay, signal)
    }
    await sleep(0, signal)
    onLine(`[demo engine] ${command}: recorded output, no OpenFOAM executed`)
    if (command === 'blockMesh') {
      await emit(['Creating block mesh from "system/blockMeshDict"', 'Writing polyMesh', '', 'Mesh Information', '  nPoints: 882', '  nCells: 400', '  nFaces: 1640', 'End'], stepDelayMs * 4)
      return 0
    }
    if (command === 'checkMesh') {
      await emit(['Checking topology...', '    Boundary definition OK.', 'Checking geometry...', '    Max aspect ratio = 1 OK.', '    Mesh non-orthogonality Max: 0 average: 0', '', 'Mesh OK.', '', 'End'], stepDelayMs * 4)
      return 0
    }
    if (SOLVERS.has(command)) {
      const control = fs.readFileSync(path.join(caseDir, 'system', 'controlDict'), 'utf8')
      const startTime = controlValue(control, 'startTime', 0)
      const endTime = controlValue(control, 'endTime', 1)
      const lines = demoSolverLog({ startTime, endTime, steps })
      const perStep = lines.length / steps
      for (let i = 0; i < lines.length; i += perStep) await emit(lines.slice(i, i + perStep), stepDelayMs)
      writeTime(caseDir, endTime)
      return 0
    }
    if (command === 'foamToVTK') {
      fs.cpSync(path.join(referenceDir, 'VTK'), path.join(caseDir, 'VTK'), { recursive: true })
      await emit(['Time: 10', '    Internal  : "VTK/cavity_10.vtk"', '    Boundary  : "VTK/movingWall/movingWall_10.vtk"', 'End'], stepDelayMs * 2)
      return 0
    }
    await emit(['End'], stepDelayMs)
    return 0
  }
}
