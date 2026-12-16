// Results artifact: the app's own Results workspace, served as static files
// (index.html + assets/ + case.json + manifest.json + vtk/**) on a claude.ai
// artifact. The fetch shim answers the workspace's /api calls from those files.
import React from 'react'
import ReactDOM from 'react-dom/client'
import './artifact.css'
import { staticFetch } from './staticBackend'
import { ResultsWorkspace } from '@/components/workbench/ResultsWorkspace'
import { useProjectStore } from '@/store/useProjectStore'

/** Where a viewer goes to install the app (README has downloads + plugin install). */
const GET_URL = 'https://github.com/PKrunal26/openfoam-studio#readme'

interface CaseInfo { id: string; name: string; title: string; prompt?: string; createdAt?: string }

window.fetch = staticFetch(window.fetch.bind(window), document.baseURI)

function Header({ info }: { info: CaseInfo }) {
  return (
    <div className="flex h-12 shrink-0 items-center gap-3 border-b bg-paper px-4">
      <span className="truncate text-[14px] font-medium text-ink">{info.name}</span>
      <span className="ml-auto hidden shrink-0 text-[12px] text-ink-3 sm:inline">Shared from OpenFOAM Studio · read only</span>
      <a
        href={GET_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="ml-auto inline-flex h-8 shrink-0 items-center bg-primary px-3 text-[12.5px] font-medium text-white hover:bg-primary-hover sm:ml-0"
      >
        Get OpenFOAM Studio
      </a>
    </div>
  )
}

async function start() {
  const root = ReactDOM.createRoot(document.getElementById('root')!)
  try {
    const res = await fetch('case.json')
    if (!res.ok) throw new Error(`case.json: ${res.status}`)
    const info = (await res.json()) as CaseInfo
    document.title = info.name
    useProjectStore.setState({
      executionAllowed: false,
      project: { id: info.id, name: info.name, prompt: info.prompt ?? '', status: 'done', createdAt: info.createdAt ?? '' },
    })
    root.render(
      <React.StrictMode>
        <div className="flex h-screen bg-wash text-ink">
          <ResultsWorkspace header={<Header info={info} />} title={info.title} />
        </div>
      </React.StrictMode>,
    )
  } catch (err) {
    root.render(<p className="p-6 text-[14px] text-ink-2">These results could not be loaded: {err instanceof Error ? err.message : String(err)}</p>)
  }
}
void start()
