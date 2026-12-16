import fs from 'node:fs'
import { checkedFile } from './files.js'

/** Text above this size is named but not streamed (a long nonuniform field list). */
export const DRAFT_PREVIEW_LIMIT = 256 * 1024

export type DraftFileEvent =
  | { type: 'draft-file'; path: string; content: string }
  | { type: 'draft-file'; path: string; size: number }

/**
 * Generation writes into a staged copy of the case and applies it only after
 * validation, so the project's own file list stays empty while the assistant
 * works. This describes one staged input file for the panel to show as a
 * read-only draft. Anything that is not a readable case input (0/, constant/
 * outside polyMesh, system/) inside `caseDir` gives null.
 */
export function draftFileEvent(caseDir: string, relPath: string, limit = DRAFT_PREVIEW_LIMIT): DraftFileEvent | null {
  const rel = relPath.split('\\').join('/')
  if (!/^(?:0|constant|system)\//.test(rel) || rel.startsWith('constant/polyMesh/')) return null
  let file: string
  try { file = checkedFile(caseDir, rel) } catch { return null }
  let size: number
  try {
    const stat = fs.statSync(file)
    if (!stat.isFile()) return null
    size = stat.size
  } catch { return null }
  if (size > limit) return { type: 'draft-file', path: rel, size }
  return { type: 'draft-file', path: rel, content: fs.readFileSync(file, 'utf8') }
}
