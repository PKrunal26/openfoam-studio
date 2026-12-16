import { backendFetch } from '@/lib/backendFetch'
import { useEffect, useRef, useState } from 'react'
import { Copy, Check } from 'lucide-react'
import { Button, IconButton, Spinner, ViridisBand, Wordmark } from '@/components/ui/primitives'
import { CliSignIn } from '@/components/settings/CliSignIn'
import { StatusBlock } from '@/components/workbench/icons'
import { cn } from '@/lib/cn'
import * as api from '@/lib/api'
import { useDialogFocus } from '@/hooks/useDialogFocus'
import { backendUrl } from '@/lib/backendUrl'

const PRIORITY_ORDER: api.HealthCheckName[] = ['backend', 'docker', 'image', 'codex_cli', 'codex_auth', 'claude_cli', 'claude_auth']

const TITLES: Record<api.HealthCheckName, string> = {
  backend: 'Application connection',
  engine: 'Simulation engine',
  docker: 'Docker Desktop',
  image: 'OpenFOAM on Docker',
  codex_cli: 'Codex CLI',
  codex_auth: 'Codex login',
  claude_cli: 'Claude Code CLI',
  claude_auth: 'AI / API credentials',
}

interface Props {
  health: api.HealthResult
  onRecheck: () => Promise<api.HealthResult>
  onOpenSettings: () => void
  onInspect: () => void
}

export function SetupModal({ health, onRecheck, onOpenSettings, onInspect }: Props) {
  const activeCheck = PRIORITY_ORDER.map((name) =>
    health.checks.find((c) => c.name === name),
  ).find((c) => c && !c.pass)

  const [fixing, setFixing] = useState(false)
  const [rechecking, setRechecking] = useState(false)
  const [fixLog, setFixLog] = useState<string[]>([])
  const [copyFlash, setCopyFlash] = useState<string | null>(null)
  const logRef = useRef<HTMLDivElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  useDialogFocus(dialogRef, true)
  useEffect(() => () => { abortRef.current?.abort() }, [])
  const abortRef = useRef<AbortController | null>(null)

  // Reset log when the active check changes (modal advances to next screen)
  useEffect(() => {
    setFixLog([])
    setFixing(false)
    setRechecking(false)
  }, [activeCheck?.name])

  // Auto-scroll log
  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight
  }, [fixLog])

  if (!activeCheck) return null

  const busy = fixing || rechecking

  const onCopy = (command: string) => {
    navigator.clipboard.writeText(command).catch(() => {})
    setCopyFlash(command)
    setTimeout(() => setCopyFlash(null), 1500)
  }

  const onAutoFix = async () => {
    setFixing(true)
    setFixLog([])
    const ctrl = new AbortController()
    abortRef.current = ctrl
    try {
      const res = await backendFetch(backendUrl('/health/fix/stream'), {
        method: 'POST',
        signal: ctrl.signal,
      })
      if (!res.ok || !res.body) throw new Error(`Fix request failed: ${res.status}`)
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
            try {
              const evt = JSON.parse(line.slice(5).trim()) as { line?: string }
              if (evt.line) setFixLog((prev) => [...prev, evt.line!])
            } catch {
              /* ignore malformed frames */
            }
          }
        }
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setFixLog((prev) => [...prev, `Error: ${(err as Error).message}`])
      }
    } finally {
      setFixing(false)
      abortRef.current = null
      await onRecheck().catch((err) => setFixLog((prev) => [...prev, String(err)]))
    }
  }

  const onManualRecheck = async () => {
    setRechecking(true)
    try {
      await onRecheck().catch((err) => setFixLog((prev) => [...prev, String(err)]))
    } finally {
      setRechecking(false)
    }
  }

  const explanation = activeCheck.name === 'backend'
    ? 'The local application server did not answer. Restart the app or the local server, then retry.'
    : activeCheck.name === 'docker'
      ? 'Docker is not reachable. Install Docker Desktop if needed, then start it.'
      : activeCheck.name === 'image'
        ? 'Download the OpenFOAM image to run simulations. It takes several minutes and needs free disk space.'
        : 'Sign in to your CLI: codex login for Codex, or claude auth login for Claude Code. Or pick an API provider in AI settings and test the connection there.'

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-paper px-4 py-6">
      <div className="app-drag fixed inset-x-0 top-0 h-10"><ViridisBand className="h-[3px]" /></div>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="setup-title" className="grid w-full max-w-[880px] gap-10 md:grid-cols-[1fr_1.15fr]">
        <section>
          <Wordmark size="lg" />
          <p className="t-eyebrow mt-10">Public alpha · setup</p>
          <h2 id="setup-title" className="t-display mt-3 text-[40px]">Prepare your first simulation.</h2>
          <p className="mt-4 text-[14.5px] leading-relaxed text-ink-2">Review editable OpenFOAM cases, run them locally in Docker, and inspect the results. Start with the supported laminar cavity.</p>
          <ul className="mt-8 border-t" aria-label="Prerequisite checklist">
            {health.checks.map((check) => (
              <li key={check.name} className={cn('flex h-10 items-center gap-3 border-b text-[13.5px]', check.name === activeCheck.name && 'font-medium')}>
                <StatusBlock status={check.pass ? 'success' : check.name === activeCheck.name ? 'failed' : 'idle'} size={12} />
                <span className="min-w-0 flex-1 truncate">{TITLES[check.name]}</span>
                <span className={cn('font-mono text-[11.5px]', check.pass ? 'text-ink-3' : 'text-bad')}>{check.pass ? 'ready' : 'needs attention'}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="pop flex flex-col self-start p-6">
          <p className="t-eyebrow">Next step</p>
          <h3 className="t-title mt-2 text-[22px]">{TITLES[activeCheck.name]}</h3>
          <p className="mt-3 text-[14px] leading-relaxed text-ink-2">{explanation}</p>
          {activeCheck.fix && !activeCheck.commands?.includes(activeCheck.fix) && <p className="mt-2 text-[13.5px] leading-relaxed text-ink-3">{activeCheck.fix}</p>}

          {activeCheck.commands && activeCheck.commands.length > 0 && (
            <div className="mt-4 grid gap-1.5">
              {activeCheck.commands.map((command) => (
                <div key={command} className="flex items-center gap-2 bg-wash px-3 py-2 font-mono text-[12.5px]">
                  <code className="min-w-0 flex-1 whitespace-pre-wrap break-all text-ink"><span className="text-ink-4">$ </span>{command}</code>
                  <IconButton label={`Copy ${command}`} onClick={() => onCopy(command)} className="h-7 w-7">
                    {copyFlash === command ? <Check size={14} /> : <Copy size={14} />}
                  </IconButton>
                </div>
              ))}
            </div>
          )}

          {(activeCheck.name === 'claude_auth' || activeCheck.name === 'codex_auth') && (
            <div className="mt-4">
              <CliSignIn provider={activeCheck.name === 'codex_auth' ? 'codex-cli' : 'claude-cli'} after="choose Check again" />
            </div>
          )}

          <div className="mt-6 flex flex-wrap gap-2">
            {activeCheck.canAutoFix && activeCheck.name !== 'claude_cli' && activeCheck.name !== 'codex_cli' && (
              <Button variant="primary" onClick={() => void onAutoFix()} disabled={busy}>
                {fixing && <Spinner size={14} />}
                {fixing ? 'Working' : activeCheck.name === 'image' ? 'Download OpenFOAM' : 'Start Docker'}
              </Button>
            )}
            <Button onClick={() => void onManualRecheck()} disabled={busy}>
              {rechecking && <Spinner size={14} />}
              {rechecking ? 'Checking' : 'Check again'}
            </Button>
            <Button variant="ghost" onClick={onOpenSettings} disabled={busy}>AI settings</Button>
            {fixing && <Button variant="danger" onClick={() => abortRef.current?.abort()}>Cancel</Button>}
          </div>

          {fixLog.length > 0 && (
            <div ref={logRef} className="mt-4 max-h-40 space-y-0.5 overflow-y-auto bg-wash px-3 py-2 font-mono text-[11.5px] text-ink-2">
              {fixLog.map((line, i) => <div key={i}>{line}</div>)}
            </div>
          )}

          <div className="mt-6 border-t pt-4">
            <button type="button" className="text-[13.5px] font-medium text-primary-ink hover:underline" onClick={() => { abortRef.current?.abort(); onInspect() }}>Continue in inspect mode</button>
            <p className="mt-1 text-[12.5px] leading-relaxed text-ink-3">Review existing cases and saved results while setup is incomplete. Running needs Docker; the assistant needs a working AI connection.</p>
          </div>
        </section>
      </div>
    </div>
  )
}
