import { useEffect, useState } from 'react'
import { useHealthLifecycle } from '@/hooks/useHealthLifecycle'
import { Workbench } from '@/components/workbench/Workbench'
import { ProjectGrid } from '@/components/home/ProjectGrid'
import { SettingsModal } from '@/components/settings/SettingsModal'
import { SetupModal } from '@/components/setup/SetupModal'
import { useProjectStore } from '@/store/useProjectStore'
import { UnsavedDialog } from '@/components/editor/UnsavedDialog'
import { useEditorStore, isDirty } from '@/store/useEditorStore'
import { useChatStore } from '@/store/useChatStore'
import { useRunsStore } from '@/store/useRunsStore'
import { useWorkbenchStore } from '@/store/useWorkbenchStore'
import { useRoute } from '@/lib/router'

export default function App() {
  const route = useRoute()
  const loadProject = useProjectStore((s) => s.loadProject)
  const clearProject = useProjectStore((s) => s.clear)
  const resetEditor = useEditorStore((s) => s.reset)
  const resetChat = useChatStore((s) => s.reset)
  const resetRuns = useRunsStore((s) => s.reset)
  const resetWorkbench = useWorkbenchStore((s) => s.reset)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [inspectMode, setInspectMode] = useState(false)

  const { health, checkNow } = useHealthLifecycle()

  useEffect(() => { useProjectStore.getState().setExecutionAllowed(health?.ok === true) }, [health?.ok])
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (useEditorStore.getState().tabs.some(isDirty)) { event.preventDefault(); event.returnValue = '' }
    }
    window.addEventListener('beforeunload', beforeUnload)
    return () => window.removeEventListener('beforeunload', beforeUnload)
  }, [])

  // Load project when route changes; clear when leaving.
  useEffect(() => {
    if (route.name === 'project') {
      // Reset per-project state first so switching directly between projects
      // (project→project hash change) doesn't leak the previous project's
      // editor tabs, chat, or run state.
      resetEditor()
      resetChat()
      resetRuns()
      resetWorkbench()
      loadProject(route.id)
    } else {
      clearProject()
      resetEditor()
      resetChat()
      resetRuns()
      resetWorkbench()
    }
  }, [
    route.name,
    route.name === 'project' ? route.id : null,
    loadProject,
    clearProject,
    resetEditor,
    resetChat,
    resetRuns,
    resetWorkbench,
  ])

  if (health && !health.ok && !inspectMode) {
    return <>
      <UnsavedDialog />
      <SetupModal health={health} onRecheck={checkNow} onOpenSettings={() => setSettingsOpen(true)} onInspect={() => setInspectMode(true)} />
      <SettingsModal open={settingsOpen} onClose={() => { setSettingsOpen(false); void checkNow() }} />
    </>
  }

  if (route.name === 'home') {
    return (
      <>
        <ProjectGrid onOpenSettings={() => setSettingsOpen(true)} inspectMode={inspectMode && !health?.ok} onOpenSetup={() => setInspectMode(false)} />
        <UnsavedDialog />
        <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      </>
    )
  }

  return (
    <>
      <Workbench
        executable={health?.ok === true}
        inspectMode={inspectMode && !health?.ok}
        onOpenSetup={() => setInspectMode(false)}
        onOpenSettings={() => setSettingsOpen(true)}
      />
      <UnsavedDialog />
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </>
  )
}
