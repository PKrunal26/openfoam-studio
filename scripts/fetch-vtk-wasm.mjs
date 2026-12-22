// Fetches the VTK.wasm runtime into classroom/web/public/vtk-wasm/.
//
// The npm package @kitware/vtk-wasm ships only the JavaScript loader; the
// WebAssembly build itself is an 85 MB binary distributed as a 13.5 MB gzip
// archive. That is too big to keep in the repository and too important to
// fetch from someone else's host at runtime, so the build downloads it once
// and the classroom serves it from its own origin.
//
// The .wasm is stored gzipped beside the plain name, and the server serves the
// gzipped copy with Content-Encoding: compressing 85 MB per request would be
// absurd on a machine shared by a class.
//
// "latest" is rebuilt upstream every few days, and the demo server rebuilds the
// site every morning, so a server that downloads it can change overnight. To
// hold a runtime that has been tested, put its archive at
// classroom/engine/vtk-wasm32-emscripten.tar.gz (or point OFS_VTK_WASM_BUNDLE at
// it): it is used instead of a download.
//
//   node scripts/fetch-vtk-wasm.mjs          download if missing
//   node scripts/fetch-vtk-wasm.mjs --force  download again
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

/** Moves with upstream; a local archive (see above) holds it still. */
const VERSION = 'latest'
const BUNDLE = `https://raw.githubusercontent.com/Kitware/vtk-wasm/dist/${VERSION}/vtk-wasm32-emscripten.tar.gz`
const BASE_NAME = 'vtkWebAssembly'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const target = path.join(root, 'classroom', 'web', 'public', 'vtk-wasm')
const force = process.argv.includes('--force')
const heldBundle = process.env.OFS_VTK_WASM_BUNDLE || path.join(root, 'classroom', 'engine', 'vtk-wasm32-emscripten.tar.gz')

const glue = path.join(target, `${BASE_NAME}.mjs`)
const binary = path.join(target, `${BASE_NAME}.wasm.gz`)
if (!force && fs.existsSync(glue) && fs.existsSync(binary)) {
  console.log(`vtk-wasm: already in ${path.relative(root, target)}`)
  process.exit(0)
}

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'vtk-wasm-'))
try {
  const archive = path.join(work, 'bundle.tar.gz')
  if (fs.existsSync(heldBundle)) {
    console.log(`vtk-wasm: using ${heldBundle}`)
    fs.copyFileSync(heldBundle, archive)
  } else {
    console.log(`vtk-wasm: downloading ${BUNDLE}`)
    const response = await fetch(BUNDLE)
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`)
    fs.writeFileSync(archive, Buffer.from(await response.arrayBuffer()))
  }

  execFileSync('tar', ['xzf', archive, '-C', work], { stdio: 'inherit' })
  const source = path.join(work, `${BASE_NAME}.wasm`)
  if (!fs.existsSync(source)) throw new Error(`the archive has no ${BASE_NAME}.wasm`)

  fs.mkdirSync(target, { recursive: true })
  fs.copyFileSync(path.join(work, `${BASE_NAME}.mjs`), glue)
  // Level 6: the archive itself is already about this size, and the file is
  // written once at build time but served to every student.
  fs.writeFileSync(binary, zlib.gzipSync(fs.readFileSync(source), { level: 6 }))

  const mb = (file) => `${(fs.statSync(file).size / 1e6).toFixed(1)} MB`
  console.log(`vtk-wasm: ${path.relative(root, glue)} (${mb(glue)}), ${path.relative(root, binary)} (${mb(binary)})`)
} finally {
  fs.rmSync(work, { recursive: true, force: true })
}
