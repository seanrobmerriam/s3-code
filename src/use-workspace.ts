import { useLiveQuery } from '@tanstack/react-db'
import { useEffect, useMemo, useState } from 'react'
import type { WorkspaceSnapshot } from './contracts/workspace'
import { openWorkspaceCollections } from './workspace.collections'
import { initialWorkspace, workspaceSnapshot } from './workspace.migration'

export function useWorkspace() {
  const [workspace, setWorkspace] = useState<Awaited<ReturnType<typeof openWorkspaceCollections>>>()
  const [attempt, setAttempt] = useState(0)
  const [openFailed, setOpenFailed] = useState(false)
  const [writeFailed, setWriteFailed] = useState(false)

  useEffect(() => {
    let active = true
    const opening = openWorkspaceCollections()
    void opening.then((result) => {
      if (active) setWorkspace(result)
    }, () => {
      if (active) setOpenFailed(true)
    })
    return () => {
      active = false
      void opening.then((result) => result.close()).catch(() => {})
    }
  }, [attempt])

  const query = useLiveQuery(() => workspace?.records)
  const data = useMemo(() => query.data ? workspaceSnapshot(query.data) : initialWorkspace, [query.data])
  const failed = openFailed || query.isLoadingError
  const ready = !!workspace && query.isReady && !failed

  function retry() {
    setWorkspace(undefined)
    setOpenFailed(false)
    setWriteFailed(false)
    setAttempt((value) => value + 1)
  }

  async function update(change: (snapshot: WorkspaceSnapshot) => WorkspaceSnapshot) {
    if (!ready || !workspace) return
    try {
      const saved = await workspace.update(change)
      setWriteFailed(false)
      return saved
    } catch {
      setWriteFailed(true)
    }
  }

  return { data, ready, failed, writeFailed, retry, update }
}
