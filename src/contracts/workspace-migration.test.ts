import { IDBFactory } from 'fake-indexeddb'
import { expect, it, vi } from 'vitest'
import { openWorkspaceCollections } from '../workspace.collections'

const legacy = JSON.stringify({
  projects: [{ id: 'workspace', name: 'First project' }],
  chats: [{ id: 'old-chat', project: 'workspace', title: 'Chat', messages: [
    { role: 'user', content: 'First' }, { role: 'assistant', content: 'Second' },
  ] }],
  projectId: 'workspace',
  chatId: 'old-chat',
})

it('imports legacy records once, retaining selection after reopening', async () => {
  const idbFactory = new IDBFactory()
  const readLegacy = vi.fn(() => legacy)
  const first = await openWorkspaceCollections({ idbFactory, readLegacy })
  try {
    expect(first.records.get('project:workspace')).toMatchObject({ value: { name: 'First project' } })
    expect(first.records.get('chat:old-chat')).toMatchObject({
      value: { messages: [{ content: 'First' }, { content: 'Second' }] },
    })
    expect(first.records.get('selection')).toMatchObject({ value: { projectId: 'workspace', chatId: 'old-chat' } })
  } finally {
    await first.close()
  }

  const reopened = await openWorkspaceCollections({ idbFactory, readLegacy })
  try {
    expect(reopened.records.get('chat:old-chat')).toBeDefined()
    expect(readLegacy).toHaveBeenCalledTimes(1)
  } finally {
    await reopened.close()
  }
})

it('allows a retry after corrupted legacy data without committing a migration marker', async () => {
  const idbFactory = new IDBFactory()
  await expect(openWorkspaceCollections({ idbFactory, readLegacy: () => '{' })).rejects.toThrow()
  const workspace = await openWorkspaceCollections({ idbFactory, readLegacy: () => legacy })
  try {
    expect(workspace.records.get('chat:old-chat')).toBeDefined()
  } finally {
    await workspace.close()
  }
})

it('serializes simultaneous initialization against the same database', async () => {
  const idbFactory = new IDBFactory()
  const readLegacy = vi.fn(() => legacy)
  const [first, second] = await Promise.all([
    openWorkspaceCollections({ idbFactory, readLegacy }),
    openWorkspaceCollections({ idbFactory, readLegacy }),
  ])
  try {
    expect(readLegacy).toHaveBeenCalledTimes(1)
    expect(first.records.get('chat:old-chat')).toEqual(second.records.get('chat:old-chat'))
  } finally {
    await Promise.all([first.close(), second.close()])
  }
})
