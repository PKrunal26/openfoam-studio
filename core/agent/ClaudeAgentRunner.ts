/**
 * Run Claude Code in headless agent mode against a project case directory.
 *
 * The user has the `claude` CLI authenticated locally (no API key required).
 * Claude Code already implements a multi-turn agent loop with Read/Write/Edit
 * tools — we spawn it with `--print --output-format stream-json` and pipe
 * each event into our own SSE vocabulary so the renderer's AgentStepsBlock
 * shows the same tool-by-tool progress users get from the AI SDK loop.
 *
 * Trade-off vs. the AI SDK loop: the host `claude` CLI's Bash tool runs on
 * the host (no Docker), so we don't expose blockMesh/checkMesh/foamRun here.
 * The model still iterates on file content but doesn't validate via the
 * solver — that step is left to the explicit "Run" button in the UI.
 */

import { spawn } from 'node:child_process'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { findClaudeBin, restrictedCliArgs, restrictedCliEnv } from './claude-runner.js'
import { getActiveModel, readConfig } from '../setup/appConfig.js'

import { AGENT_SYSTEM_PROMPT } from './prompts/agent-system-prompt.js'
import type { AgentEvent } from './tools.js'
import type { Message } from './types.js'

export interface RunClaudeAgentOptions {
  caseDir: string
  prompt: string
  history?: Message[]
  onEvent: (e: AgentEvent) => void
  signal?: AbortSignal
  timeoutMs?: number
  readOnly?: boolean
}

export interface ClaudeAgentResult {
  finishReason: 'success' | 'error' | 'aborted'
  stepCount: number
  finishSummary: string | null
  /** Plain-text final result from Claude (the `result` field of the final event). */
  finalText: string
}

/** Claude CLI stream-json event shape (the subset we care about). */
interface CliStreamEvent {
  type: 'system' | 'assistant' | 'user' | 'result' | string
  subtype?: string
  // For assistant messages
  message?: {
    content?: Array<
      | { type: 'text'; text: string }
      | { type: 'tool_use'; id: string; name: string; input: unknown }
      | { type: 'tool_result'; tool_use_id: string; content?: unknown; is_error?: boolean }
    >
    role?: string
  }
  // For result events
  result?: string
  is_error?: boolean
  // system/thinking_tokens: running estimate of the open thinking block
  estimated_tokens?: number
  // With --include-partial-messages: raw API stream events of the open turn
  event?: {
    type: string
    index?: number
    content_block?: { type: string; name?: string }
    delta?: { type: string; partial_json?: string }
  }
}

const PROGRESS_VERB: Record<string, string> = { Write: 'Writing', Edit: 'Editing', Read: 'Reading' }

/**
 * Live progress for a turn that has not finished yet. The CLI only emits an
 * `assistant` message once a whole turn is done, which for a large case can
 * be minutes; partial events say what the model is doing meanwhile.
 */
function createProgressTracker(caseDir: string, emit: (message: string) => void) {
  const blocks = new Map<number, { name: string; json: string; announced: boolean }>()
  let last = ''
  const say = (message: string) => { if (message !== last) { last = message; emit(message) } }
  /** Thinking is redacted, but the CLI reports its running token estimate (~1/s). */
  const thinkingTokens = (estimated: number) => {
    const hundreds = Math.floor(estimated / 100)
    if (hundreds < 1) return
    say(`Thinking through the setup · ${hundreds < 10 ? `${hundreds * 100}` : `${(hundreds / 10).toFixed(1)}k`} tokens`)
  }
  const stream = (event: NonNullable<CliStreamEvent['event']>) => {
    const index = event.index ?? -1
    if (event.type === 'content_block_start' && event.content_block) {
      const block = event.content_block
      if (block.type === 'thinking') say('Thinking through the setup…')
      else if (block.type === 'text') say('Writing the summary…')
      else if (block.type === 'tool_use' && block.name) {
        blocks.set(index, { name: block.name, json: '', announced: false })
        if (block.name === 'Glob' || block.name === 'Grep') say('Looking through the case files…')
      }
      return
    }
    if (event.type === 'content_block_delta' && event.delta?.type === 'input_json_delta') {
      const block = blocks.get(index)
      if (!block || block.announced || !PROGRESS_VERB[block.name]) return
      block.json += event.delta.partial_json ?? ''
      const match = /"file_path"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(block.json)
      if (!match) return
      block.announced = true
      const absolute = match[1]!
      const relative = path.isAbsolute(absolute) ? path.relative(caseDir, absolute) : absolute
      const shown = relative.startsWith('..') ? path.basename(absolute) : relative.split(path.sep).join('/')
      say(`${PROGRESS_VERB[block.name]} ${shown}…`)
    }
  }
  return { stream, thinkingTokens }
}

const TOOL_NAME_MAP: Record<string, string> = {
  Read: 'read_case_file',
  Write: 'write_case_file',
  Edit: 'edit_case_file',
  Glob: 'list_case_files',
  Grep: 'list_case_files',
}

/** Map a Claude CLI tool input back into our agent event vocabulary. */
function normaliseToolInput(toolName: string, input: unknown, caseDir: string): unknown {
  if (!input || typeof input !== 'object') return input
  const i = input as Record<string, unknown>
  if (toolName === 'Read' || toolName === 'Write' || toolName === 'Edit') {
    const filePath = typeof i['file_path'] === 'string' ? (i['file_path'] as string) : undefined
    if (filePath) {
      const rel = path.relative(caseDir, filePath).replace(/\\/g, '/')
      const safeRel = rel.startsWith('..') ? filePath : rel
      if (toolName === 'Write') return { path: safeRel, content: typeof i['content'] === 'string' ? i['content'] : '' }
      if (toolName === 'Edit') return { path: safeRel, oldText: i['old_string'], newText: i['new_string'] }
      return { path: safeRel }
    }
  }
  return input
}

function previewToolResult(content: unknown, max = 300): string {
  let text = ''
  if (typeof content === 'string') {
    text = content
  } else if (Array.isArray(content)) {
    text = content
      .map((c) => (c && typeof c === 'object' && 'text' in c && typeof (c as { text: unknown }).text === 'string' ? (c as { text: string }).text : ''))
      .filter(Boolean)
      .join('\n')
  }
  text = text.replace(/\s+/g, ' ').trim()
  return text.length > max ? text.slice(0, max - 1) + '…' : text
}

export async function runClaudeAgent(opts: RunClaudeAgentOptions): Promise<ClaudeAgentResult> {
  const { caseDir, prompt, history, onEvent } = opts
  const limitMs = opts.timeoutMs ?? 10 * 60_000
  const deadline = AbortSignal.timeout(limitMs)
  const signal = AbortSignal.any([opts.signal ?? new AbortController().signal, deadline])
  signal.throwIfAborted()
  const binary = findClaudeBin()
  const safetyArgs = restrictedCliArgs(binary, opts.readOnly ? 'Read,Glob,Grep' : 'Read,Write,Edit,Glob,Grep')

  // Compose the user input: prior history + current request.
  const userText = (() => {
    const lines: string[] = []
    if (history && history.length > 0) {
      lines.push('Prior conversation:')
      lines.push('---')
      for (const m of history) {
        lines.push(`${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
      }
      lines.push('---', '')
    }
    if (opts.readOnly) lines.push('Explanation-only request. Read case inputs and answer; no files or commands may be changed.')
    lines.push(`Request: ${prompt}`)
    lines.push('')
    lines.push(
      `Work inside the directory ${caseDir}. All file paths you Read/Write/Edit ` +
        `must be inside this directory. Do not run shell commands — after you finish, ` +
        `the app automatically validates the case with blockMesh and a short foamRun ` +
        `and auto-fixes what it can, so focus on getting the dictionaries right. ` +
        `When finished, print a short Markdown summary: what you set up (with key ` +
        `numbers), and any assumptions or caveats. If the request is too ambiguous ` +
        `to pin down the physics, write NO files and instead reply with 2-3 targeted ` +
        `questions, each with a proposed default.`,
    )
    return lines.join('\n')
  })()

  return new Promise<ClaudeAgentResult>((resolve, reject) => {
    // Pipe the user prompt via stdin (avoids any shell-escaping pitfalls with
    // long multi-line content). The system prompt goes via --append-system-prompt
    // because there isn't a stdin-accessible variant.
    // Note: we deliberately do NOT pass --bare. --bare disables the keychain
    // and OAuth auth, which means a user who logged in via `claude /login`
    // (the most common no-API-key path) would be rejected here.
    const model = getActiveModel(readConfig())
    const args = [
      '--print',
      '--output-format', 'stream-json',
      '--verbose',
      '--include-partial-messages',
      ...(model ? ['--model', model] : []),
      ...safetyArgs,
      '--append-system-prompt', AGENT_SYSTEM_PROMPT,
      '--allowedTools', opts.readOnly ? 'Read,Glob,Grep' : 'Read,Write,Edit,Glob,Grep',
    ]

    const child = spawn(binary, args, {
      cwd: caseDir,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: restrictedCliEnv(),
    })

    child.stdin.end(userText)

    let stdoutBuf = ''
    let stderrBuf = ''
    let stepCount = 0
    let finishSummary: string | null = null
    let finalText = ''
    const toolCallToId = new Map<string, string>()
    const toolCallStarted = new Map<string, number>()
    const toolCallNames = new Map<string, string>()
    // Case-relative path per Write/Edit call so successful results can emit
    // `file` events — the server uses those to know what changed this turn.
    const toolCallPaths = new Map<string, string>()

    let killTimer: NodeJS.Timeout | undefined
    let terminalReceived = false
    let terminalError = false
    const onAbort = () => {
      try { child.kill('SIGTERM'); killTimer = setTimeout(() => child.kill('SIGKILL'), 1_000); killTimer.unref() } catch { /* ignore */ }
    }
    if (signal) {
      if (signal.aborted) onAbort()
      else signal.addEventListener('abort', onAbort, { once: true })
    }

    const trackProgress = createProgressTracker(caseDir, (message) => onEvent({ type: 'status', message }))
    const handleEvent = (evt: CliStreamEvent) => {
      if (evt.type === 'stream_event' && evt.event) {
        trackProgress.stream(evt.event)
      } else if (evt.type === 'system' && evt.subtype === 'thinking_tokens' && typeof evt.estimated_tokens === 'number') {
        trackProgress.thinkingTokens(evt.estimated_tokens)
      } else if (evt.type === 'assistant' && evt.message?.content) {
        let stepHadAction = false
        for (const block of evt.message.content) {
          if (block.type === 'text' && block.text) {
            // Treat each text block as the "thought" for a step.
            stepCount++
            stepHadAction = true
            finalText = block.text
            onEvent({ type: 'agent-step', index: stepCount, text: block.text })
          } else if (block.type === 'tool_use') {
            const id = block.id
            const ourTool = TOOL_NAME_MAP[block.name] ?? block.name
            toolCallToId.set(id, id)
            toolCallNames.set(id, ourTool)
            toolCallStarted.set(id, Date.now())
            const normalised = normaliseToolInput(block.name, block.input, caseDir)
            if (
              (ourTool === 'write_case_file' || ourTool === 'edit_case_file') &&
              normalised && typeof normalised === 'object' &&
              typeof (normalised as { path?: unknown }).path === 'string'
            ) {
              const rel = (normalised as { path: string }).path
              if (!path.isAbsolute(rel) && !rel.startsWith('..')) toolCallPaths.set(id, rel)
            }
            onEvent({
              type: 'tool-call',
              id,
              tool: ourTool,
              args: normalised,
            })
          }
        }
        if (!stepHadAction && evt.message.content.some((b) => b.type === 'tool_use')) {
          stepCount++
          onEvent({ type: 'agent-step', index: stepCount })
        }
      } else if (evt.type === 'user' && evt.message?.content) {
        for (const block of evt.message.content) {
          if (block.type === 'tool_result') {
            const id = block.tool_use_id
            const tool = toolCallNames.get(id) ?? 'tool'
            const startedAt = toolCallStarted.get(id) ?? Date.now()
            const ok = !block.is_error
            const preview = previewToolResult(block.content)
            onEvent({
              type: 'tool-result',
              id,
              tool,
              ok,
              preview,
              durationMs: Date.now() - startedAt,
            })
            // Write/Edit success → emit a `file` event; the server tracks these
            // to report exactly which files changed this turn.
            if (ok && (tool === 'write_case_file' || tool === 'edit_case_file')) {
              const rel = toolCallPaths.get(id)
              if (rel) {
                let size = 0
                try { size = fs.statSync(path.join(caseDir, rel)).size } catch { /* deleted or unreadable */ }
                onEvent({ type: 'file', path: rel, size })
              }
            }
          }
        }
      } else if (evt.type === 'result') {
        terminalReceived = true
        terminalError = Boolean(evt.is_error) || evt.subtype !== 'success'
        if (typeof evt.result === 'string') {
          finishSummary = evt.result.trim() || null
          finalText = evt.result
        }
      }
    }

    const flushLines = () => {
      let idx: number
      while ((idx = stdoutBuf.indexOf('\n')) >= 0) {
        const line = stdoutBuf.slice(0, idx).trim()
        stdoutBuf = stdoutBuf.slice(idx + 1)
        if (!line) continue
        try {
          const evt = JSON.parse(line) as CliStreamEvent
          handleEvent(evt)
        } catch {
          // Non-JSON noise (rare with --bare) — ignore.
        }
      }
    }

    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      stdoutBuf += chunk
      if (stdoutBuf.length > 8 * 1024 * 1024) { onAbort(); reject(new Error('Claude CLI output limit exceeded')); return }
      flushLines()
    })
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => { stderrBuf = (stderrBuf + chunk).slice(-64 * 1024) })

    child.on('error', (err) => {
      signal.removeEventListener('abort', onAbort)
      if (killTimer) clearTimeout(killTimer)
      reject(new Error(`failed to spawn claude CLI: ${err.message}`))
    })

    child.on('close', (code) => {
      signal.removeEventListener('abort', onAbort)
      if (killTimer) clearTimeout(killTimer)
      // Drain any tail.
      if (stdoutBuf.length > 0) {
        stdoutBuf += '\n'
        flushLines()
      }

      // Our own deadline is a failure the user must see; only the caller's
      // cancellation (Stop, closed window) is a quiet abort.
      if (deadline.aborted && !opts.signal?.aborted) {
        const minutes = Math.round(limitMs / 60_000)
        reject(new Error(`The assistant did not finish within ${minutes >= 1 ? `${minutes} minute${minutes === 1 ? '' : 's'}` : `${Math.round(limitMs / 1000)} seconds`}, so nothing was changed. Try a shorter request, or a faster model in AI settings.`))
        return
      }
      if (signal?.aborted) {
        resolve({ finishReason: 'aborted', stepCount, finishSummary, finalText })
        return
      }
      if (code !== 0 || !terminalReceived || terminalError) {
        const tail = stderrBuf.split('\n').slice(-5).join('\n').trim() || stdoutBuf.slice(-200)
        reject(new Error(`claude CLI exited with code ${code}: ${tail}`))
        return
      }
      resolve({ finishReason: 'success', stepCount, finishSummary, finalText })
    })
  })
}
