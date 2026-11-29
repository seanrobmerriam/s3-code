import { expect, it } from 'vitest'
import { resolveWorkspaceSelection, workspaceNameSchema, workspaceSearchSchema, type WorkspaceSnapshot } from './workspace'

const workspace: WorkspaceSnapshot = {
  projects: [{ id: 'default', name: 'Default' }, { id: 'legacy', name: 'Legacy' }],
  chats: [{ id: 'old-chat', project: 'legacy', title: 'Chat', messages: [] }],
  projectId: 'legacy',
  chatId: 'old-chat',
}

it('uses the migrated selection for a bare URL', () => {
  expect(resolveWorkspaceSelection(workspace, {})).toEqual({ project: 'legacy', chat: 'old-chat' })
})

it('handles deleted IDs, mismatched chats, and project-only links', () => {
  expect(resolveWorkspaceSelection(workspace, { project: 'deleted' })).toEqual({ project: 'default' })
  expect(resolveWorkspaceSelection(workspace, { project: 'default', chat: 'old-chat' })).toEqual({ project: 'default' })
  expect(resolveWorkspaceSelection(workspace, { project: 'legacy' })).toEqual({ project: 'legacy' })
})

it('ignores malformed search values while accepting legacy string IDs', () => {
  expect(workspaceSearchSchema.parse({ project: 3, chat: ['old-chat'] })).toEqual({})
  expect(workspaceSearchSchema.parse({ project: 'legacy', chat: 'old-chat' })).toEqual({ project: 'legacy', chat: 'old-chat' })
})


it('trims workspace names and rejects blank and oversized values', () => {
  expect(workspaceNameSchema.parse('  New project  ')).toBe('New project')
  expect(workspaceNameSchema.safeParse('   ').success).toBe(false)
  expect(workspaceNameSchema.safeParse('a'.repeat(61)).success).toBe(false)
})
