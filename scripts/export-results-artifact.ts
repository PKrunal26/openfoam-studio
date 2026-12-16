// Copies one project's foamToVTK output into the built results artifact
// (artifact-dist/results/) as case.json + manifest.json + vtk/**.
// Usage: npx vite build -c vite.artifact.config.ts
//        npx tsx scripts/export-results-artifact.ts <project dir> [display name]
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildVtkSeries, classifyVtkFile } from '../core/postprocess/vtkSeries'

const [projectDir, nameArg] = process.argv.slice(2)
if (!projectDir) throw new Error('usage: export-results-artifact.ts <project dir> [display name]')
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifact-dist', 'results')
if (!statSync(path.join(out, 'index.html'), { throwIfNoEntry: false })) throw new Error('Build first: npx vite build -c vite.artifact.config.ts')

const vtkRoot = path.join(projectDir, 'case', 'VTK')
const relPaths: string[] = []
const walk = (dir: string) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full)
    else if (/\.(vtk|vtu|vtp|vtm)$/i.test(entry.name)) relPaths.push(path.relative(vtkRoot, full).split(path.sep).join('/'))
  }
}
walk(vtkRoot)
if (relPaths.length === 0) throw new Error(`No VTK files under ${vtkRoot}`)

rmSync(path.join(out, 'vtk'), { recursive: true, force: true })
const files = relPaths.map((relPath) => {
  const src = path.join(vtkRoot, ...relPath.split('/'))
  const dest = path.join(out, 'vtk', ...relPath.split('/'))
  mkdirSync(path.dirname(dest), { recursive: true })
  copyFileSync(src, dest)
  const info = classifyVtkFile(relPath)
  return { relPath, size: statSync(src).size, ext: path.extname(relPath).toLowerCase(), time: info.time, kind: info.kind, patchName: info.patchName }
})
const runsFile = path.join(projectDir, 'runs.jsonl')
const runs = statSync(runsFile, { throwIfNoEntry: false })
  ? readFileSync(runsFile, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as { id: string; status: string; inputRevision?: string })
  : []
const solved = runs.filter((run) => run.status === 'success').at(-1)
writeFileSync(path.join(out, 'manifest.json'), JSON.stringify({ runId: solved?.id ?? null, inputRevision: solved?.inputRevision ?? null, files, series: buildVtkSeries(relPaths) }))

const meta = JSON.parse(readFileSync(path.join(projectDir, 'meta.json'), 'utf8')) as { id: string; name: string; createdAt?: string }
writeFileSync(path.join(out, 'case.json'), JSON.stringify({ id: meta.id, name: nameArg ?? meta.name, title: 'Saved fields', createdAt: meta.createdAt }))
const total = files.reduce((n, f) => n + f.size, 0)
console.log(`${files.length} VTK files, ${(total / 1048576).toFixed(1)} MB → ${out}`)
