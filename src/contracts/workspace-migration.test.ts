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

it('commits project deletion and chat reassignment together across open workspaces', async () => {
  const idbFactory = new IDBFactory()
  const first = await openWorkspaceCollections({ idbFactory, readLegacy: () => legacy })
  const second = await openWorkspaceCollections({ idbFactory })
  try {
    await first.update((data) => ({ ...data, projects: [...data.projects, { id: 'destination', name: 'Other' }] }))
    await second.update((data) => ({
      ...data,
      projects: data.projects.filter((project) => project.id !== 'workspace'),
      chats: data.chats.map((chat) => ({ ...chat, project: 'destination' })),
      projectId: 'destination',
    }))
    const rows = await first.records.utils.exportData()
    expect(rows).not.toContainEqual(expect.objectContaining({ kind: 'project', value: expect.objectContaining({ id: 'workspace' }) }))
    expect(rows).toContainEqual(expect.objectContaining({ kind: 'chat', value: expect.objectContaining({ project: 'destination' }) }))
  } finally {
    await Promise.all([first.close(), second.close()])
  }
})

it('rolls back optimistic changes when persistence rejects', async () => {
  const workspace = await openWorkspaceCollections({ idbFactory: new IDBFactory(), readLegacy: () => legacy })
  const persist = vi.spyOn(workspace.records.utils, 'acceptMutations')
    .mockRejectedValueOnce(new Error('simulated quota failure'))
  const rename = () => workspace.update((data) => ({
    ...data, projects: data.projects.map((project) => ({ ...project, name: 'Renamed' })),
  }))
  try {
    await expect(rename()).rejects.toThrow('simulated quota failure')
    expect(workspace.records.get('project:workspace')).toMatchObject({ value: { name: 'First project' } })
    await rename()
    expect(workspace.records.get('project:workspace')).toMatchObject({ value: { name: 'Renamed' } })
  } finally {
    persist.mockRestore()
    await workspace.close()
  }
})

it('rejects a concurrent chat move to a project that was deleted first', async () => {
  const idbFactory = new IDBFactory()
  const first = await openWorkspaceCollections({ idbFactory, readLegacy: () => legacy })
  const second = await openWorkspaceCollections({ idbFactory })
  try {
    await first.update((data) => ({ ...data, projects: [...data.projects, { id: 'destination', name: 'Other' }] }))
    const removal = first.update((data) => ({
      ...data, projects: data.projects.filter((project) => project.id !== 'destination'),
    }))
    const move = second.update((data) => ({
      ...data, chats: data.chats.map((chat) => ({ ...chat, project: 'destination' })),
    }))
    const [removed, moved] = await Promise.allSettled([removal, move])
    expect(removed.status).toBe('fulfilled')
    expect(moved.status).toBe('rejected')
    const rows = await first.records.utils.exportData()
    expect(rows).toContainEqual(expect.objectContaining({ kind: 'chat', value: expect.objectContaining({ project: 'workspace' }) }))
  } finally {
    await Promise.all([first.close(), second.close()])
  }
})
