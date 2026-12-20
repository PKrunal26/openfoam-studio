/**
 * The part of a failed command's log that says why it failed.
 *
 * A validation log holds every step's output in order (blockMesh, checkMesh, the solver), so
 * its start is mesh output and the error sits near its end. Showing the first few hundred
 * characters hid the actual error (junction run, Dec 20: the engine's "cannot read" line was
 * at character ~1465 of a log cut at 400).
 */

const FATAL = /FOAM FATAL (?:IO )?ERROR/
const ERRORISH = /\b(?:error|cannot|could not|refus\w*|not supported|failed|missing)\b/i

function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function cap(text: string, max: number): string {
  return text.length > max ? text.slice(0, max - 1) + '…' : text
}

/** The last error block of a log, or the last error-like line, or the log's tail. */
export function failureExcerpt(log: string, max = 400): string {
  const lines = log.split(/\r?\n/)
  let fatal = -1
  for (let i = lines.length - 1; i >= 0; i--) if (FATAL.test(lines[i]!)) { fatal = i; break }
  if (fatal >= 0) {
    // The header, then the message lines up to the next blank line after some text.
    const block: string[] = [lines[fatal]!]
    for (let i = fatal + 1; i < lines.length && block.length < 12; i++) {
      const line = lines[i]!
      if (!line.trim()) { if (block.length > 1) break; continue }
      block.push(line)
    }
    return cap(collapse(block.join(' ')), max)
  }
  for (let i = lines.length - 1; i >= 0; i--) {
    if (ERRORISH.test(lines[i]!)) return cap(collapse(lines.slice(i, i + 3).join(' ')), max)
  }
  const tail = collapse(log)
  return tail.length > max ? '…' + tail.slice(tail.length - (max - 1)) : tail
}

/** The validation note shown under the assistant's answer when isolated validation fails. */
export function validationFailureNote(result: { failedCommand?: string | undefined; log: string; fields?: { issues: string[] } | undefined }): string {
  const issues = result.fields?.issues.filter(Boolean) ?? []
  const why = issues.length ? cap(collapse(issues.join('; ')), 400) : failureExcerpt(result.log)
  return `Isolated validation failed at ${result.failedCommand ?? 'solver validation'}: ${why}. Inspect the log and review a proposed correction before running.`
}
