import { QueryClient } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import { directoryQueryOptions, fileActionMutationOptions } from '../workspace.queries'

const { listDirectory, applyFileAction } = vi.hoisted(() => ({
  listDirectory: vi.fn(),
  applyFileAction: vi.fn(),
}))
vi.mock('../workspace.functions', () => ({ listDirectory, applyFileAction }))

it('shares directory requests and refreshes the affected listing after rename', async () => {
  const client = new QueryClient()
  const segments = ['src']
  const listing = directoryQueryOptions(segments)
  listDirectory.mockResolvedValueOnce({
    ok: true, data: { name: 'workspace', entries: [{ name: 'old.txt', kind: 'file' }] },
  })
  const [table, tree] = await Promise.all([client.ensureQueryData(listing), client.fetchQuery(listing)])
  expect(table).toEqual(tree)
  expect(listDirectory).toHaveBeenCalledTimes(1)

  applyFileAction.mockResolvedValueOnce({ ok: true, data: null })
  await client.getMutationCache().build(client, fileActionMutationOptions(client))
    .execute({ action: 'rename', segments: [...segments, 'old.txt'], name: 'new.txt' })
  expect(client.getQueryState(listing.queryKey)?.isInvalidated).toBe(true)

  listDirectory.mockResolvedValueOnce({
    ok: true, data: { name: 'workspace', entries: [{ name: 'new.txt', kind: 'file' }] },
  })
  await expect(client.fetchQuery(listing)).resolves.toMatchObject({ entries: [{ name: 'new.txt' }] })
})
