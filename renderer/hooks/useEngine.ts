import { useEffect } from 'react'
import { create } from 'zustand'
import * as api from '../lib/api'

const engineStore = create<{ info: api.EngineInfo | null; requested: boolean }>(() => ({ info: null, requested: false }))

/** Which engine this build runs, read once from the server. */
export function useEngine(): api.EngineInfo | null {
  const info = engineStore((s) => s.info)
  useEffect(() => {
    if (engineStore.getState().requested) return
    engineStore.setState({ requested: true })
    api.getEngine().then((value) => engineStore.setState({ info: value })).catch(() => engineStore.setState({ requested: false }))
  }, [])
  return info
}
