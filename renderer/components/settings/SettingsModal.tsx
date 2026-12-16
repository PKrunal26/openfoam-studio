import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import * as api from '@/lib/api'
import { useDialogFocus } from '@/hooks/useDialogFocus'
import { Select } from '@/components/ui/select'
import { Button, Notice, Spinner, Tag, ViridisBand } from '@/components/ui/primitives'
import { CliSignIn } from './CliSignIn'

interface Props {
  open: boolean
  onClose: () => void
}

const CUSTOM_MODEL = '__custom__'

const PROVIDER_HINTS: Record<string, string> = {
  'codex-cli': 'Uses your local Codex login. No API key needed here.',
  'claude-cli': 'Uses your local Claude Code login. No key needed here.',
  anthropic: 'Get a key at console.anthropic.com. Stored locally only.',
  openai: 'Get a key at platform.openai.com. Stored locally only.',
  google: 'Get a key at aistudio.google.com. Stored locally only.',
  'openai-compatible':
    'Any OpenAI-compatible endpoint: Ollama, LM Studio, OpenRouter, Groq… Key optional for local servers.',
}

export function SettingsModal({ open, onClose }: Props) {
  const [settings, setSettings] = useState<api.Settings | null>(null)
  const [provider, setProvider] = useState<api.Settings['provider']>('codex-cli')
  const [model, setModel] = useState('')
  const [customModel, setCustomModel] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [customBaseURL, setCustomBaseURL] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [savedFlash, setSavedFlash] = useState(false)
  const dialogRef = useRef<HTMLDivElement>(null)
  useDialogFocus(dialogRef, open, onClose)
  const [connection, setConnection] = useState<{ ok: boolean; message: string } | null>(null)
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const operation = useRef(0)
  const testAbort = useRef<AbortController | null>(null)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setError(null)
    setConnection(null)
    api
      .getSettings()
      .then((s) => {
        if (cancelled) return
        setSettings(s)
        setProvider(s.provider)
        const info = s.providers.find((p) => p.id === s.provider)
        const options = info?.models ?? []
        const inList = options.some((m) => m.id === s.model)
        // Model IDs outside the suggestion list are valid (user-typed) —
        // surface them through the Custom row instead of silently swapping.
        setModel(options.length === 0 || inList ? s.model ?? '' : CUSTOM_MODEL)
        setCustomModel(inList ? '' : s.model ?? '')
        setCustomBaseURL(s.customBaseURL ?? '')
        setApiKey('')
      })
      .catch((err) => { if (!cancelled) setError(err instanceof Error ? err.message : String(err)) })
    return () => { cancelled = true }
  }, [open])

  // Focus/Escape are owned by the dialog hook; close clears the saved flash.
  useEffect(() => {
    operation.current++
    testAbort.current?.abort()
    setSaving(false)
    if (!open) { setSavedFlash(false); return }
    return () => {
      if (flashTimer.current) clearTimeout(flashTimer.current)
    }
  }, [open])

  if (!open) return null

  const providerInfo = settings?.providers.find((p) => p.id === provider)
  const modelOptions = providerInfo?.models ?? []
  const usesModelDropdown = modelOptions.length > 0
  const isCustomModel = usesModelDropdown && model === CUSTOM_MODEL
  const requiresKey = provider !== 'codex-cli' && provider !== 'claude-cli' && provider !== 'openai-compatible'
  const acceptsKey = provider !== 'codex-cli' && provider !== 'claude-cli'
  const hasKey = settings?.hasKeys?.[provider] ?? false

  const effectiveModel = (isCustomModel ? customModel : model).trim()
  // Until /settings answers, the form state is a placeholder (codex-cli, no
  // model): nothing may be edited or saved, or it would overwrite the real choice.
  const busy = saving || !settings

  const onSave = async (test = false) => {
    if (busy) return
    setError(null)
    if (requiresKey && !hasKey && !apiKey.trim()) {
      setError(`${providerInfo?.label ?? provider} needs an API key before it can generate anything.`)
      return
    }
    if (provider === 'openai-compatible' && !customBaseURL.trim()) {
      setError('Enter the base URL of your OpenAI-compatible endpoint (e.g. http://localhost:11434/v1).')
      return
    }
    if (isCustomModel && !effectiveModel) {
      setError('Enter a model ID, or pick one from the list.')
      return
    }
    setSaving(true)
    setConnection(null)
    const token = ++operation.current
    try {
      await api.updateSettings({
        provider,
        model: effectiveModel || undefined,
        apiKey: apiKey || undefined,
        customBaseURL: provider === 'openai-compatible' ? customBaseURL : '',
      })
      if (token !== operation.current) return
      setSavedFlash(true)
      if (flashTimer.current) clearTimeout(flashTimer.current)
      flashTimer.current = setTimeout(() => setSavedFlash(false), 1500)
      // Refresh display state without revealing key
      const fresh = await api.getSettings()
      if (token !== operation.current) return
      setSettings(fresh)
      setApiKey('')
      if (test) {
        const controller = new AbortController()
        testAbort.current = controller
        const result = await api.testSettings(controller.signal)
        if (token === operation.current) setConnection(result)
      }
    } catch (err) {
      if (token === operation.current) setError(err instanceof Error ? err.message : String(err))
    } finally {
      if (token === operation.current) { setSaving(false); testAbort.current = null }
    }
  }

  const label = 'text-[13px] text-ink-2'
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 px-4 py-6" onClick={onClose} role="dialog" aria-modal="true" aria-label="Settings">
      <div ref={dialogRef} onClick={(e) => e.stopPropagation()} className="pop flex max-h-[88vh] w-full max-w-[480px] flex-col">
        <ViridisBand className="h-[3px] shrink-0" />
        <header className="flex shrink-0 items-start justify-between px-6 pb-4 pt-5">
          <div>
            <p className="t-eyebrow">Settings</p>
            <h2 className="t-title mt-1.5 text-[22px]">AI provider</h2>
          </div>
          <button type="button" onClick={onClose} className="-mr-2 -mt-1 flex h-8 w-8 items-center justify-center text-ink-3 hover:bg-wash hover:text-ink" aria-label="Close"><X size={17} /></button>
        </header>

        <div className="grid min-h-0 gap-5 overflow-y-auto px-6 pb-6">
          {error && <Notice tone="error">{error}</Notice>}
          {!settings && !error && <p className="text-[13px] text-ink-3">Loading settings…</p>}
          {settings && (<>

          <label className="grid gap-1.5">
            <span className={label}>Provider</span>
            <Select
              disabled={busy}
              title="AI provider"
              value={provider}
              onChange={(v) => {
                const nextProvider = v as api.Settings['provider']
                const nextInfo = settings?.providers.find((p) => p.id === nextProvider)
                setProvider(nextProvider)
                setModel(nextInfo?.defaultModel ?? '')
                setCustomModel('')
                setApiKey('')
                setError(null)
                setConnection(null)
              }}
            >
              {(settings?.providers ?? []).map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </Select>
            <span className="text-[12.5px] leading-snug text-ink-3">{PROVIDER_HINTS[provider]}</span>
          </label>

          <label className="grid gap-1.5">
            <span className={label}>Model</span>
            {usesModelDropdown ? (
              <Select disabled={busy} title="AI model" value={model} onChange={(value) => { setModel(value); setConnection(null) }}>
                {modelOptions.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                <option value={CUSTOM_MODEL}>Custom model ID</option>
              </Select>
            ) : (
              <input disabled={busy} value={model} onChange={(e) => { setModel(e.target.value); setConnection(null) }} placeholder={providerInfo?.defaultModel || 'e.g. llama3.1:70b'} className="field-input font-mono text-[13px]" />
            )}
            {isCustomModel && (
              <input disabled={busy} autoFocus aria-label="Custom model ID" value={customModel} onChange={(e) => { setCustomModel(e.target.value); setConnection(null) }} placeholder="Exact model ID, e.g. claude-opus-5-5" className="field-input mt-1 font-mono text-[13px]" />
            )}
          </label>

          {acceptsKey && (
            <label className="grid gap-1.5">
              <span className={`flex items-center justify-between ${label}`}>
                <span>API key{provider === 'openai-compatible' ? <span className="text-ink-4"> optional</span> : null}</span>
                {hasKey && <Tag tone="ok">Stored</Tag>}
              </span>
              <input disabled={busy} type="password" value={apiKey} onChange={(e) => { setApiKey(e.target.value); setConnection(null) }} placeholder={hasKey ? 'Leave empty to keep the stored key' : 'Paste your key'} autoComplete="off" className="field-input font-mono text-[13px]" />
              {hasKey && (
                <button
                  type="button" disabled={busy} className="justify-self-start text-[12.5px] text-ink-3 underline underline-offset-2 hover:text-bad"
                  onClick={async () => { setSaving(true); setError(null); try { await api.updateSettings({ removeApiKeys: [provider] }); setSettings(await api.getSettings()); setConnection(null) } catch (err) { setError(String(err)) } finally { setSaving(false) } }}
                >
                  Remove the stored key
                </button>
              )}
            </label>
          )}

          {provider === 'openai-compatible' && (
            <label className="grid gap-1.5">
              <span className={label}>Base URL</span>
              <input disabled={busy} value={customBaseURL} onChange={(e) => { setCustomBaseURL(e.target.value); setConnection(null) }} placeholder="http://localhost:11434/v1" className="field-input font-mono text-[13px]" />
            </label>
          )}

          {provider === 'openai-compatible' && <Notice tone="warning">Compatible endpoints support bounded cavity generation. Questions and refinements depend on the endpoint; review the files it writes.</Notice>}
          {connection && <Notice tone={connection.ok ? 'info' : 'error'}>{connection.message}</Notice>}
          {(provider === 'claude-cli' || provider === 'codex-cli') && !connection?.ok && (connection || (settings?.provider === provider && !settings.hasAuth)) && (
            <CliSignIn provider={provider} after="choose Save and test" />
          )}
          </>)}
          <p className="text-[12.5px] leading-relaxed text-ink-3">Your prompts and the relevant case files go to the selected AI service. Keys stay in local settings; a local endpoint receives data at the URL you set. Saving does not check access. The connection test sends a tiny prompt and may cost a fraction of a cent.</p>
        </div>

        <footer className="flex shrink-0 items-center justify-end gap-2 border-t px-6 py-3.5">
          {savedFlash && <span className="mr-auto font-mono text-[12px] text-ok">Saved</span>}
          <Button variant="ghost" disabled={busy} onClick={() => void onSave(true)}>Save and test</Button>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => void onSave()} disabled={busy}>{saving ? <><Spinner size={14} /> Saving</> : 'Save'}</Button>
        </footer>
      </div>
    </div>
  )
}
