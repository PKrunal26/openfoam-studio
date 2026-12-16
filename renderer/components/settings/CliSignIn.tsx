import { useState } from 'react'
import { SquareTerminal } from 'lucide-react'
import * as api from '@/lib/api'
import { Button, Notice, Spinner } from '@/components/ui/primitives'

const COMMAND: Record<'claude-cli' | 'codex-cli', string> = {
  'claude-cli': 'claude auth login',
  'codex-cli': 'codex login',
}

/**
 * Sign-in help for the two CLI providers: opens a terminal already running the
 * CLI's login command. The login itself happens in that terminal and the
 * browser it opens; afterwards the user re-tests the connection.
 */
export function CliSignIn({ provider, after }: { provider: 'claude-cli' | 'codex-cli'; after: string }) {
  const [state, setState] = useState<'idle' | 'opening' | 'opened'>('idle')
  const [error, setError] = useState<string | null>(null)
  const open = async () => {
    setState('opening'); setError(null)
    try { await api.openLoginTerminal(provider); setState('opened') }
    catch (err) { setError(err instanceof Error ? err.message : String(err)); setState('idle') }
  }
  return (
    <div className="border-l-[3px] border-primary bg-wash px-3.5 py-3">
      <p className="text-[13.5px] font-medium">Sign in to {provider === 'claude-cli' ? 'Claude Code' : 'Codex'}</p>
      <p className="mt-1 text-[12.5px] leading-relaxed text-ink-2">
        Opens a terminal running <code className="font-mono text-[12px]">{COMMAND[provider]}</code>. Finish in the browser it opens, then {after}.
      </p>
      <div className="mt-2.5 flex items-center gap-3">
        <Button size="sm" onClick={() => void open()} disabled={state === 'opening'}>
          {state === 'opening' ? <Spinner size={13} /> : <SquareTerminal size={14} />} Open Terminal
        </Button>
        {state === 'opened' && <span className="text-[12.5px] text-ink-3">Terminal opened.</span>}
      </div>
      {error && <Notice tone="error" className="mt-2.5">{error}</Notice>}
    </div>
  )
}
