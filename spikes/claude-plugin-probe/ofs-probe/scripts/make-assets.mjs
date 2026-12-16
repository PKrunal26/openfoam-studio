// Writes the pane's pictures: assets/mesh.svg (desktop, VS Code) and
// assets/mesh.png (terminal). Run: node scripts/make-assets.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { meshPng, meshSvg } from '../server/mesh.mjs'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
fs.mkdirSync(path.join(root, 'assets'), { recursive: true })
fs.writeFileSync(path.join(root, 'assets', 'mesh.svg'), meshSvg())
fs.writeFileSync(path.join(root, 'assets', 'mesh.png'), meshPng())
