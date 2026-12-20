/**
 * Typed client for the built-in engine's API contract (protocol 2, `foam-engine serve`).
 *
 * The types come from core/engine/api/foam-api.ts, generated from the engine's own Rust
 * definition (copied here by the solver repo's scripts/api_export_to_app.sh; never edit it by
 * hand). One engine process serves many requests at once: each request carries an id, progress
 * events and the final reply or error come back tagged with it.
 *
 * Engines built before the contract have no `serve` command; connectEngine then fails with
 * EngineUnavailableError and callers fall back to the old per-command protocol (rustEngine.ts).
 */
import { spawn } from 'child_process'
import readline from 'readline'
import type { ApiError, Call, CallFor, ClientMessage, ErrorCode, OpName, Progress, ReplyFor, ServerMessage } from './api/foam-api.js'
import { PROTOCOL } from './api/foam-api.js'

/** A request the engine answered with an error: `message` is plain words, shown to the user as is. */
export class EngineApiError extends Error {
  readonly code: ErrorCode
  readonly hint?: string
  readonly file?: string
  constructor(error: ApiError) {
    super(error.message)
    this.name = 'EngineApiError'
    this.code = error.code
    if (error.hint) this.hint = error.hint
    if (error.file) this.file = error.file
  }
}

/** The engine could not be reached through the contract (missing, too old, or it would not start). */
export class EngineUnavailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'EngineUnavailableError'
  }
}

export interface CallOptions {
  onProgress?: (event: Progress) => void
  /** Abort asks the engine to cancel; the engine's final reply or error still settles the call. */
  signal?: AbortSignal
}

export interface EngineClient {
  readonly engine: string
  readonly contract: string
  readonly implemented: OpName[]
  /** False once the engine process has exited. */
  readonly alive: boolean
  call<O extends OpName>(call: CallFor<O> & { op: O }, options?: CallOptions): Promise<ReplyFor<O>>
  close(): Promise<void>
}

interface Pending {
  resolve: (reply: unknown) => void
  reject: (error: Error) => void
  onProgress?: (event: Progress) => void
}

export function connectEngine(binary: string, options: { client?: string; timeoutMs?: number } = {}): Promise<EngineClient> {
  return new Promise((resolveConnect, rejectConnect) => {
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(binary, ['serve'], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    } catch (err) {
      rejectConnect(new EngineUnavailableError(`the built-in engine could not start (${err instanceof Error ? err.message : String(err)})`))
      return
    }
    const pending = new Map<number, Pending>()
    let nextId = 1
    let alive = true
    let connected = false
    let stderr = ''
    const send = (message: ClientMessage) => {
      if (alive) child.stdin!.write(JSON.stringify(message) + '\n')
    }
    const failConnect = (reason: string) => {
      if (connected) return
      connected = true
      clearTimeout(timer)
      try { child.kill() } catch { /* already gone */ }
      rejectConnect(new EngineUnavailableError(reason))
    }
    const timer = setTimeout(() => failConnect('the built-in engine did not answer'), options.timeoutMs ?? 10_000)
    timer.unref?.()

    child.stdin!.on('error', () => { /* the engine exited; the close handler reports it */ })
    child.stderr!.on('data', (chunk: Buffer) => { stderr = (stderr + chunk.toString()).slice(-2000) })
    child.on('error', err => failConnect(`the built-in engine could not start (${err.message})`))
    child.on('close', code => {
      alive = false
      failConnect(`the built-in engine has no API contract (exit ${code ?? 'signal'}${stderr.trim() ? `: ${stderr.trim().split('\n').pop()}` : ''})`)
      const error = new Error('The built-in engine stopped unexpectedly. Run again to restart it.')
      for (const p of pending.values()) p.reject(error)
      pending.clear()
    })

    const client: EngineClient = {
      engine: '',
      contract: '',
      implemented: [],
      get alive() { return alive },
      call(call, callOptions = {}) {
        if (!alive) return Promise.reject(new Error('The built-in engine stopped unexpectedly. Run again to restart it.'))
        const id = nextId++
        return new Promise((resolve, reject) => {
          const signal = callOptions.signal
          const onAbort = () => send({ type: 'cancel', id })
          const done = () => signal?.removeEventListener('abort', onAbort)
          pending.set(id, {
            resolve: reply => { done(); resolve(reply as never) },
            reject: error => { done(); reject(error) },
            ...(callOptions.onProgress ? { onProgress: callOptions.onProgress } : {}),
          })
          send({ type: 'request', id, call: call as Call })
          if (signal?.aborted) onAbort()
          else signal?.addEventListener('abort', onAbort, { once: true })
        })
      },
      close() {
        return new Promise(resolve => {
          if (!alive) { resolve(); return }
          child.once('close', () => resolve())
          child.stdin!.end()
        })
      },
    }

    readline.createInterface({ input: child.stdout! }).on('line', raw => {
      let message: ServerMessage
      try { message = JSON.parse(raw) as ServerMessage } catch { return }
      if (!connected) {
        if (message.type === 'welcome' && message.protocol === PROTOCOL) {
          connected = true
          clearTimeout(timer)
          Object.assign(client, { engine: message.engine, contract: message.contract ?? '', implemented: message.implemented ?? [] })
          resolveConnect(client)
        } else {
          failConnect(message.type === 'error' ? message.error.message : 'the built-in engine does not speak API protocol 2')
        }
        return
      }
      if (message.type === 'progress') pending.get(message.id)?.onProgress?.(message.event)
      else if (message.type === 'reply') { pending.get(message.id)?.resolve(message.reply); pending.delete(message.id) }
      else if (message.type === 'error' && message.id != null) { pending.get(message.id)?.reject(new EngineApiError(message.error)); pending.delete(message.id) }
    })

    send({ type: 'hello', protocols: [PROTOCOL], client: options.client ?? 'openfoam-studio' })
  })
}
