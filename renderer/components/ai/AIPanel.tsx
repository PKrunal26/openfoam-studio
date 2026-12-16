import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Eraser, X } from 'lucide-react'
import { cn } from '@/lib/cn'
import { Notice } from '@/components/ui/primitives'
import { useProjectStore } from '@/store/useProjectStore'
import { useEditorStore, isDirty } from '@/store/useEditorStore'
import { useChatStore } from '@/store/useChatStore'
import { useRunsStore } from '@/store/useRunsStore'
import { MessageBlock } from './blocks/MessageBlock'
import { ThinkingBlock } from './blocks/ThinkingBlock'
import { FilesWrittenBlock } from './blocks/FilesWrittenBlock'
import { AgentStepsBlock } from './blocks/AgentStepsBlock'
import { DiagnosisDiffBlock } from './blocks/DiagnosisDiffBlock'
import { ChatInput } from './ChatInput'

const SUGGESTIONS = [
  { prompt: 'Lid-driven cavity at Re=100', intent: 'edit' as const },
  { prompt: 'Explain the assumptions in this case', intent: 'question' as const },
  { prompt: 'Review the boundary conditions without changing files', intent: 'question' as const },
]

export function AIPanel({ onClose }: { onClose?: () => void }) {
  const executionAllowed = useProjectStore((s) => s.executionAllowed)
  const project = useProjectStore((s) => s.project)
  const refreshFiles = useProjectStore((s) => s.refreshFiles)
  const messages = useChatStore((s) => s.messages)
  const streaming = useChatStore((s) => s.streaming)
  const setMessages = useChatStore((s) => s.setMessages)
  const sendPrompt = useChatStore((s) => s.sendPrompt)
  const cancel = useChatStore((s) => s.cancel)
  const clearHistory = useChatStore((s) => s.clearHistory)
  const diagnosis = useRunsStore((s) => s.diagnosis)
  const [confirmClear, setConfirmClear] = useState(false)
  const [clearError, setClearError] = useState<string | null>(null)

  // Hydrate chat from project meta whenever the project changes.
  const hydratedFor = useRef<string | null>(null)
  useEffect(() => {
    if (!project) {
      setMessages([])
      hydratedFor.current = null
      return
    }
    if (hydratedFor.current === project.id) return
    hydratedFor.current = project.id
    const persisted = (project.messages ?? [])
      .map((m) => ({
        role: m.role === 'assistant' ? ('assistant' as const) : ('user' as const),
        content: m.content,
        ts: typeof m.ts === 'string' ? m.ts : typeof m.timestamp === 'string' ? m.timestamp : undefined,
        filesChanged: m.filesChanged,
        agentSteps: m.agentSteps,
      }))
      .filter((m) => m.role === 'user' || m.role === 'assistant')
    setMessages(persisted)

    // Project freshly created with an initial prompt → kick off generation once
    // so the prompt the user typed actually runs. Gate on status 'idle' (only
    // set at creation) so clearing chat history later can't silently re-trigger
    // a fresh generation on the next visit.
    const initialPrompt = project.prompt?.trim()
    if (executionAllowed && project.status === 'idle' && persisted.length === 0 && initialPrompt) {
      sendPrompt(project.id, initialPrompt, {
        onFilesWritten: () => { void refreshFiles(); void useEditorStore.getState().reloadFiles(project.id) },
      })
    }
  }, [project, executionAllowed, setMessages, sendPrompt, refreshFiles])

  // Auto-scroll on updates — but only when the user is already near the
  // bottom, so scrolling up to read history isn't hijacked mid-stream.
  const scrollRef = useRef<HTMLDivElement>(null)
  const pinnedToBottom = useRef(true)
  const onScroll = () => {
    const el = scrollRef.current
    if (!el) return
    pinnedToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48
  }
  useEffect(() => {
    const el = scrollRef.current
    if (!el || !pinnedToBottom.current) return
    el.scrollTop = el.scrollHeight
  }, [
    messages.length,
    streaming?.filesWritten.length,
    streaming?.elapsed,
    streaming?.agentSteps.length,
    streaming?.pendingToolCalls.length,
  ])

  const onSubmit = (prompt: string, intent: 'question' | 'edit') => {
    if (!project || !executionAllowed) return
    if (intent === 'edit' && useEditorStore.getState().tabs.some(isDirty)) {
      setClearError('Save or discard file edits before asking the assistant to change the case.'); return
    }
    pinnedToBottom.current = true
    sendPrompt(project.id, prompt, {
      intent,
      onFilesWritten: () => {
        void refreshFiles()
        void useEditorStore.getState().reloadFiles(project.id)
      },
    })
  }

  const onClear = async () => {
    if (!project) return
    if (!confirmClear) {
      setConfirmClear(true)
      // Two-step confirm: quietly re-arm after a moment if not confirmed.
      setTimeout(() => setConfirmClear(false), 3000)
      return
    }
    setConfirmClear(false)
    setClearError(null)
    try {
      await clearHistory(project.id)
    } catch (err) {
      setClearError(err instanceof Error ? err.message : String(err))
    }
  }

  const empty = messages.length === 0 && !streaming && !diagnosis

  return (
    <aside className="flex h-full w-[372px] shrink-0 flex-col border-l bg-paper" aria-label="Assistant">
      <header className="flex shrink-0 items-start gap-2 px-6 pb-4 pt-5">
        <div className="min-w-0 flex-1">
          <p className="t-eyebrow">Assistant</p>
          <h2 className="t-title mt-1.5 text-[20px]">{empty ? 'Describe a simulation' : 'Conversation'}</h2>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={onClear}
            disabled={!!streaming}
            title={confirmClear ? 'Click again to clear the conversation' : 'Clear the conversation'}
            className={cn('-mt-1 flex h-8 items-center gap-1.5 px-2 text-[12.5px] disabled:opacity-40', confirmClear ? 'bg-bad-tint font-medium text-bad' : 'text-ink-3 hover:bg-wash hover:text-ink')}
          >
            <Eraser size={14} />
            {confirmClear ? 'Clear?' : null}
          </button>
        )}
        {onClose && (
          <button type="button" aria-label="Close the assistant" title="Close the assistant" className="-mr-2 -mt-1 flex h-8 w-8 items-center justify-center text-ink-3 hover:bg-wash hover:text-ink" onClick={onClose}>
            <X size={17} />
          </button>
        )}
      </header>

      <div ref={scrollRef} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
        {clearError && <Notice tone="error" className="mb-4">{clearError}</Notice>}
        {empty ? (
          <div>
            <p className="text-[13.5px] leading-relaxed text-ink-2">
              Say what you want to simulate in plain English. The assistant writes the OpenFOAM case, meshes it and smoke-tests the solver. Ask it anything about the case as you go.
            </p>
            {project && executionAllowed && (
              <>
                <p className="t-eyebrow mb-2 mt-6">Try</p>
                <ul className="grid gap-1.5">
                  {SUGGESTIONS.map((s) => (
                    <li key={s.prompt}>
                      <button type="button" onClick={() => onSubmit(s.prompt, s.intent)} className="group flex w-full items-center gap-3 border border-line px-3.5 py-2.5 text-left text-[13px] text-ink-2 transition-colors hover:border-ink hover:text-ink">
                        <span className="min-w-0 flex-1">{s.prompt}</span>
                        <ArrowRight size={14} className="shrink-0 text-ink-4 group-hover:text-ink" />
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        ) : (
          // minmax(0,1fr): a wide code block scrolls inside itself instead of widening the panel.
          <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
            {messages.map((m, i) => <MessageBlock key={i} message={m} />)}
            {streaming && (
              <>
                <ThinkingBlock status={streaming.status} thinking={streaming.thinking} elapsed={streaming.elapsed} error={streaming.error} />
                {(streaming.agentSteps.length > 0 || streaming.pendingToolCalls.length > 0 || streaming.finishSummary) && (
                  <AgentStepsBlock steps={streaming.agentSteps} pending={streaming.pendingToolCalls} finishSummary={streaming.finishSummary} />
                )}
                {streaming.filesWritten.length > 0 && <FilesWrittenBlock files={streaming.filesWritten} />}
              </>
            )}
            {diagnosis && <DiagnosisDiffBlock diagnosis={diagnosis} />}
          </div>
        )}
      </div>

      <footer className="shrink-0 border-t px-4 py-3">
        <ChatInput
          onSubmit={onSubmit}
          disabled={!executionAllowed}
          onCancel={cancel}
          streaming={!!streaming}
          placeholder={!executionAllowed ? 'Finish setup to use the assistant' : project ? 'Describe the simulation' : 'Open a project to chat'}
        />
      </footer>
    </aside>
  )
}
