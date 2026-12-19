import { backendFetch } from './backendFetch'
import { backendUrl } from './backendUrl'

/**
 * SSE wrappers for the OpenFOAM Studio backend.
 *
 * The backend uses POST + SSE (not GET + EventSource), so we use fetch with a
 * streaming response and manually parse the `data: {...}\n\n` framing.
 */

export type GenerateEvent =
  | { type: 'status'; message: string }
  | { type: 'thinking'; message: string; elapsed?: number }
  | { type: 'file'; path: string; content?: string }
  // A file the assistant wrote into the staged case, not applied yet. Large
  // files carry `size` instead of `content`.
  | { type: 'draft-file'; path: string; content?: string; size?: number }
  | { type: 'done'; status?: string }
  | { type: 'error'; message: string }
  // Agent loop events — emitted only for AI-SDK-driven multi-turn generation.
  | { type: 'agent-step'; index: number; text?: string }
  | { type: 'tool-call'; id: string; tool: string; args: unknown }
  | { type: 'tool-progress'; id: string; line: string }
  | { type: 'tool-result'; id: string; tool: string; ok: boolean; preview?: string; durationMs: number }
  | { type: 'finish'; summary: string }
  // Authoritative final message emitted just before `done` — matches what the
  // server persisted, across all provider paths (agent finish, CLI, local).
  | { type: 'finish-summary'; summary: string }

export type RunEvent =
  | { type: 'run-started'; runId: string }
  | { type: 'log'; line: string }
  | { type: 'residual'; field: string; iteration: number; value: number }
  | { type: 'exit'; cmd: string; code: number }
  | { type: 'error'; message: string }
  | { type: 'diagnosis'; result: unknown }
  | { type: 'exhausted' }
  | { type: 'unknown-error'; log: string }
  | { type: 'done'; status?: string; warnings?: string[] }

interface StreamHandle {
  abort: () => void
}

export async function* iterateSSE(res: Response): AsyncGenerator<unknown, void, void> {
  if (!res.ok || !res.body) {
    // The server explains refusals as {"error": "..."}; show that, not the bare status.
    const reason = res.ok ? null : await res.json().then((body: { error?: unknown }) => (typeof body.error === 'string' ? body.error : null)).catch(() => null)
    throw new Error(reason ?? `SSE request failed: ${res.status} ${res.statusText}`.trim())
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let idx: number
    while ((idx = buffer.indexOf('\n\n')) >= 0) {
      const frame = buffer.slice(0, idx).trim()
      buffer = buffer.slice(idx + 2)
      for (const line of frame.split('\n')) {
        if (!line.startsWith('data:')) continue
        const payload = line.slice(5).trim()
        if (!payload) continue
        try {
          yield JSON.parse(payload)
        } catch {
          // Ignore malformed frames — backend is the only writer, this should
          // never happen in practice.
        }
      }
    }
  }
}

export function streamGenerate(
  projectId: string,
  prompt: string,
  handlers: {
    onEvent?: (e: GenerateEvent) => void
    onError?: (err: Error) => void
    onClose?: () => void
  },
  intent?: 'question' | 'edit',
): StreamHandle {
  const ctrl = new AbortController()
  ;(async () => {
    try {
      const res = await backendFetch(backendUrl(`/api/projects/${projectId}/generate`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, intent }),
        signal: ctrl.signal,
      })
      for await (const evt of iterateSSE(res)) {
        if (ctrl.signal.aborted) break
        handlers.onEvent?.(evt as GenerateEvent)
      }
      handlers.onClose?.()
    } catch (err) {
      if ((err as { name?: string }).name === 'AbortError') {
        handlers.onClose?.()
        return
      }
      handlers.onError?.(err instanceof Error ? err : new Error(String(err)))
      handlers.onClose?.()
    }
  })()
  return { abort: () => ctrl.abort() }
}

export type PostprocessEvent =
  | { type: 'log'; line: string }
  | { type: 'exit'; cmd: string; code: number }
  | { type: 'error'; message: string }
  | { type: 'done'; status?: string }

/** Re-runs foamToVTK on a solved case so the Results tab has data. */
export function streamPostprocess(
  projectId: string,
  handlers: {
    onEvent?: (e: PostprocessEvent) => void
    onError?: (err: Error) => void
    onClose?: () => void
  },
  fields?: string[],
  /** Convert this run's saved snapshot instead of the current case. */
  runId?: string,
): StreamHandle {
  const ctrl = new AbortController()
  ;(async () => {
    try {
      const res = await backendFetch(backendUrl(`/api/projects/${projectId}/postprocess`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...(fields ? { fields } : {}), ...(runId ? { runId } : {}) }),
        signal: ctrl.signal,
      })
      for await (const evt of iterateSSE(res)) {
        if (ctrl.signal.aborted) break
        handlers.onEvent?.(evt as PostprocessEvent)
      }
      handlers.onClose?.()
    } catch (err) {
      if ((err as { name?: string }).name === 'AbortError') {
        handlers.onClose?.()
        return
      }
      handlers.onError?.(err instanceof Error ? err : new Error(String(err)))
      handlers.onClose?.()
    }
  })()
  return { abort: () => ctrl.abort() }
}

export function streamRun(
  projectId: string,
  handlers: {
    onEvent?: (e: RunEvent) => void
    onError?: (err: Error) => void
    onClose?: () => void
  },
  /** 'mesh' stops after blockMesh, checkMesh and the mesh export. */
  stage?: 'mesh',
): StreamHandle {
  const ctrl = new AbortController()
  ;(async () => {
    try {
      const res = await backendFetch(backendUrl(`/api/projects/${projectId}/run`), {
        method: 'POST',
        ...(stage ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stage }) } : {}),
        signal: ctrl.signal,
      })
      for await (const evt of iterateSSE(res)) {
        if (ctrl.signal.aborted) break
        handlers.onEvent?.(evt as RunEvent)
      }
      handlers.onClose?.()
    } catch (err) {
      if ((err as { name?: string }).name === 'AbortError') {
        handlers.onClose?.()
        return
      }
      handlers.onError?.(err instanceof Error ? err : new Error(String(err)))
      handlers.onClose?.()
    }
  })()
  return { abort: () => ctrl.abort() }
}
