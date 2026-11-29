import { mutationOptions, queryOptions, type QueryClient } from '@tanstack/react-query'
import type { FileAction, SaveFileRequest } from './contracts/files'
import { applyFileAction, getCodexStatus, getWorkspaceCapabilities, listDirectory, readFile, saveFile, signInToCodex } from './workspace.functions'

export function directoryQueryOptions(segments: string[]) {
  return queryOptions({
    queryKey: ['workspace', 'directory', ...segments] as const,
    queryFn: async ({ signal }) => {
      const result = await listDirectory({ data: { segments }, signal })
      if (!result.ok) throw new Error(result.message)
      return result.data
    },
    staleTime: 10_000,
    retry: false,
    meta: { ssr: false },
  })
}


export function fileQueryOptions(segments: string[]) {
  return queryOptions({
    queryKey: ['workspace', 'file', ...segments] as const,
    queryFn: async ({ signal }) => {
      const result = await readFile({ data: { segments }, signal })
      if (!result.ok) throw new Error(result.message)
      return result.data
    },
    staleTime: 0,
    retry: false,
    meta: { ssr: false },
  })
}

export function saveFileMutationOptions(queryClient: QueryClient) {
  return mutationOptions({
    retry: false,
    mutationFn: async (data: SaveFileRequest) => {
      const result = await saveFile({ data })
      if (!result.ok) throw new Error(result.message)
      return result.data
    },
    onSuccess: async ({ version }, { segments, text }) => {
      const { queryKey } = fileQueryOptions(segments)
      await queryClient.cancelQueries({ queryKey, exact: true })
      queryClient.setQueryData(queryKey, { text, version })
    },
  })
}


export function fileActionMutationOptions(queryClient: QueryClient) {
  return mutationOptions({
    retry: false,
    mutationFn: async (data: FileAction) => {
      const result = await applyFileAction({ data })
      if (!result.ok) throw new Error(result.message)
    },
    onSuccess: async (_, { action, segments }) => {
      if (action === 'reveal') return
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: directoryQueryOptions(segments.slice(0, -1)).queryKey, exact: true }),
        queryClient.invalidateQueries({ queryKey: directoryQueryOptions(segments).queryKey }),
        queryClient.invalidateQueries({ queryKey: fileQueryOptions(segments).queryKey }),
      ])
    },
  })
}

export const codexStatusQuery = queryOptions({
  queryKey: ['workspace', 'codex', 'status'],
  queryFn: async ({ signal }) => {
    const result = await getCodexStatus({ signal })
    if (!result.ok) throw new Error(result.message)
    return result.data
  },
  retry: false,
  refetchOnWindowFocus: false,
  meta: { ssr: false },
})

export function codexSignInMutationOptions(queryClient: QueryClient) {
  return mutationOptions({
    retry: false,
    mutationFn: async (signal: AbortSignal) => {
      const result = await signInToCodex({ signal })
      if (!result.ok) throw new Error(result.message)
      if (!result.data.connected) throw new Error('ChatGPT sign-in did not complete.')
      return result.data
    },
    onSuccess: async (data) => {
      await queryClient.cancelQueries({ queryKey: codexStatusQuery.queryKey, exact: true })
      queryClient.setQueryData(codexStatusQuery.queryKey, data)
    },
  })
}


export const workspaceCapabilitiesQuery = queryOptions({
  queryKey: ['workspace', 'capabilities'],
  queryFn: ({ signal }) => getWorkspaceCapabilities({ signal }),
  staleTime: Infinity,
})
