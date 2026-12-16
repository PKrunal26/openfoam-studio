// OpenFOAM dictionary parser with source spans, for form editing.
//
// Parses the statement structure of a dictionary file: `key value;` entries and
// `key { ... }` sub-dictionaries, at any depth. Values are kept as source text
// (`uniform (1 0 0)`, `Gauss linear`, `0.001 [m^2/s]`) with their exact offsets,
// so setEntry() can rewrite one value and leave every other byte untouched.
//
// List values are scanned, not parsed, so a 10^6-entry `nonuniform List` costs
// one linear pass. The one exception is a list that holds dictionaries, as a
// blockMeshDict `boundary ( name { type wall; ... } ... );` does: those inner
// dictionaries are parsed and reachable by name through the entry.
//
// Directives (`#include ...`) and macro statements (`$p;`) are skipped.

export interface FoamEntry {
  kind: 'entry'
  key: string
  /** Value source text, trimmed. */
  value: string
  /** Offsets of the trimmed value in the source. */
  start: number
  end: number
  /** Dictionaries found inside a list value, e.g. blockMesh boundary patches. */
  listDicts?: FoamDict[]
}

export interface FoamDict {
  kind: 'dict'
  key: string
  children: FoamNode[]
  /** Offset of the opening brace (or 0 for the root). */
  open: number
  /** Offset of the closing brace (or the source length for the root). */
  close: number
}

export type FoamNode = FoamEntry | FoamDict

export interface FoamLeaf {
  path: string[]
  entry: FoamEntry
}

const WS = /\s/

/** Skip whitespace and comments from `i`; returns the next significant offset. */
function skipTrivia(src: string, i: number, end: number): number {
  while (i < end) {
    const c = src[i]!
    if (WS.test(c)) { i++; continue }
    if (c === '/' && src[i + 1] === '/') {
      const nl = src.indexOf('\n', i)
      i = nl < 0 || nl > end ? end : nl + 1
      continue
    }
    if (c === '/' && src[i + 1] === '*') {
      const close = src.indexOf('*/', i + 2)
      i = close < 0 || close > end ? end : close + 2
      continue
    }
    break
  }
  return i
}

/** Skip a quoted string starting at `i` (on the quote); returns the offset after it. */
function skipString(src: string, i: number, end: number): number {
  i++
  while (i < end) {
    const c = src[i]
    if (c === '\\') { i += 2; continue }
    if (c === '"') return i + 1
    i++
  }
  return end
}

/** Read a key at `i`. Parentheses inside a key (`div(phi,U)`) are kept balanced. */
function readKey(src: string, i: number, end: number): number {
  if (src[i] === '"') return skipString(src, i, end)
  let depth = 0
  while (i < end) {
    const c = src[i]!
    if (c === '(') depth++
    else if (c === ')') { if (depth === 0) break; depth-- }
    else if (depth === 0 && (WS.test(c) || c === ';' || c === '{' || c === '}')) break
    i++
  }
  return i
}

/**
 * Scan a value from `i` to its terminating `;` at bracket depth zero, or to an
 * unmatched `}` when the semicolon is missing. Returns the terminator offset.
 */
function scanValue(src: string, i: number, end: number): number {
  let depth = 0
  while (i < end) {
    const c = src[i]!
    if (c === '"') { i = skipString(src, i, end); continue }
    if (c === '/' && (src[i + 1] === '/' || src[i + 1] === '*')) { i = skipTrivia(src, i, end); continue }
    if (c === '(' || c === '[' || c === '{') depth++
    else if (c === ')' || c === ']' || c === '}') {
      if (depth === 0) return i
      depth--
    } else if (c === ';' && depth === 0) return i
    i++
  }
  return end
}

/** Parse statements between `start` and the `}` that closes them (or `end`). */
function parseBody(src: string, start: number, end: number, children: FoamNode[]): number {
  let i = start
  while (true) {
    i = skipTrivia(src, i, end)
    if (i >= end) return end
    const c = src[i]!
    if (c === '}') return i
    if (c === ';') { i++; continue }
    if (c === '#') {
      const nl = src.indexOf('\n', i)
      i = nl < 0 || nl > end ? end : nl + 1
      continue
    }
    const keyEnd = readKey(src, i, end)
    if (keyEnd === i) { i++; continue }
    const key = src.slice(i, keyEnd)
    let j = skipTrivia(src, keyEnd, end)
    if (src[j] === '{') {
      const dict: FoamDict = { kind: 'dict', key, children: [], open: j, close: end }
      const close = parseBody(src, j + 1, end, dict.children)
      dict.close = close
      children.push(dict)
      i = close + 1
      continue
    }
    const stop = scanValue(src, j, end)
    let valueEnd = stop
    while (valueEnd > j && WS.test(src[valueEnd - 1]!)) valueEnd--
    i = src[stop] === ';' ? stop + 1 : stop
    if (key.startsWith('$')) continue
    const entry: FoamEntry = { kind: 'entry', key, value: src.slice(j, valueEnd), start: j, end: valueEnd }
    const listDicts = parseListDicts(src, j, valueEnd)
    if (listDicts) entry.listDicts = listDicts
    children.push(entry)
    j = valueEnd
  }
}

/** If the value at [start, end) is a `( ... )` list containing `{`, parse its dictionaries. */
function parseListDicts(src: string, start: number, end: number): FoamDict[] | undefined {
  if (src[start] !== '(' || src[end - 1] !== ')') return undefined
  const brace = src.indexOf('{', start)
  if (brace < 0 || brace >= end) return undefined
  const nodes: FoamNode[] = []
  parseBody(src, start + 1, end - 1, nodes)
  const dicts = nodes.filter((node): node is FoamDict => node.kind === 'dict')
  return dicts.length ? dicts : undefined
}

export function parseFoam(text: string): FoamDict {
  const root: FoamDict = { kind: 'dict', key: '', children: [], open: 0, close: text.length }
  let i = 0
  // A stray `}` at top level would end parseBody early; step over it and carry on.
  while (i < text.length) {
    const stop = parseBody(text, i, text.length, root.children)
    if (stop >= text.length) break
    i = stop + 1
  }
  return root
}

function childrenOf(node: FoamNode): FoamNode[] | undefined {
  if (node.kind === 'dict') return node.children
  return node.listDicts
}

export function getNode(root: FoamDict, path: string[]): FoamNode | undefined {
  let node: FoamNode | undefined = root
  for (const key of path) {
    const children: FoamNode[] | undefined = node ? childrenOf(node) : undefined
    if (!children) return undefined
    // Later definitions win in OpenFOAM, so search from the end.
    node = [...children].reverse().find((child) => child.key === key)
    if (!node) return undefined
  }
  return node
}

export function getValue(root: FoamDict, path: string[]): string | undefined {
  const node = getNode(root, path)
  return node?.kind === 'entry' ? node.value : undefined
}

/** Every entry below `dict` with its key path, skipping the FoamFile header. */
export function leafEntries(dict: FoamDict, prefix: string[] = []): FoamLeaf[] {
  const out: FoamLeaf[] = []
  for (const child of dict.children) {
    if (prefix.length === 0 && child.key === 'FoamFile') continue
    if (child.kind === 'dict') out.push(...leafEntries(child, [...prefix, child.key]))
    else out.push({ path: [...prefix, child.key], entry: child })
  }
  return out
}

function lineIndent(src: string, offset: number): string {
  const lineStart = src.lastIndexOf('\n', offset - 1) + 1
  const match = /^[ \t]*/.exec(src.slice(lineStart, offset))
  return match ? match[0] : ''
}

function formatEntry(indent: string, key: string, value: string): string {
  return `${indent}${key.padEnd(Math.max(16, key.length + 1))}${value};`
}

/**
 * Set the value at `path`. An existing entry has only its value text replaced.
 * A missing entry is inserted into its parent dictionary, creating missing
 * dictionaries on the way; a missing top-level entry is appended.
 */
export function setEntry(text: string, path: string[], value: string): string {
  if (path.length === 0) return text
  const root = parseFoam(text)
  const existing = getNode(root, path)
  if (existing?.kind === 'entry') return text.slice(0, existing.start) + value + text.slice(existing.end)
  if (existing?.kind === 'dict') return text

  // Deepest existing dictionary along the path (getNode also walks list dictionaries).
  let depth = path.length - 1
  let parent: FoamDict = root
  for (; depth > 0; depth--) {
    const node = getNode(root, path.slice(0, depth))
    if (node?.kind === 'dict') { parent = node; break }
    if (node?.kind === 'entry') return text
  }

  const missing = path.slice(depth)
  const isRoot = parent === root
  const baseIndent = isRoot ? '' : `${lineIndent(text, parent.open)}    `
  const lines: string[] = []
  let indent = baseIndent
  for (const key of missing.slice(0, -1)) {
    lines.push(`${indent}${key}`, `${indent}{`)
    indent += '    '
  }
  lines.push(formatEntry(indent, missing[missing.length - 1]!, value))
  for (let k = missing.length - 2; k >= 0; k--) {
    indent = indent.slice(4)
    lines.push(`${indent}}`)
  }
  const block = lines.join('\n')

  if (isRoot) {
    // Append before a trailing footer comment if there is one.
    const footer = text.lastIndexOf('// ****')
    const tailIsFooter = footer >= 0 && text.slice(footer).split('\n').filter((line) => line.trim()).length === 1
    if (!tailIsFooter) return `${text.replace(/\s*$/, '')}\n\n${block}\n`
    return `${text.slice(0, footer).replace(/\s*$/, '')}\n\n${block}\n\n${text.slice(footer)}`
  }
  // Insert before the parent's closing brace, on its own line.
  const closeLineStart = text.lastIndexOf('\n', parent.close - 1) + 1
  const onOwnLine = /^[ \t]*$/.test(text.slice(closeLineStart, parent.close))
  if (onOwnLine) {
    const head = text.slice(0, closeLineStart).replace(/[ \t]*\n?$/, '\n')
    return `${head}${block}\n${text.slice(closeLineStart)}`
  }
  return `${text.slice(0, parent.close)} ${block.trim()} ${text.slice(parent.close)}`
}
