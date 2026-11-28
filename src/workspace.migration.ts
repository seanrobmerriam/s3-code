import { z } from 'zod'
import { providerSchema } from './contracts/chat'
import { chatSchema, projectSchema, readWorkspaceSnapshot, type WorkspaceSnapshot } from './contracts/workspace'

export const legacyWorkspaceKey = 's3-code/workspace/v1'

export const initialWorkspace: WorkspaceSnapshot = {
  projects: [{ id: 'workspace', name: 's3-code' }],
  chats: [],
  projectId: 'workspace',
  chatId: '',
}

const position = z.number().int().nonnegative()
export const workspaceRecordSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('project'), position, value: projectSchema }),
  z.object({ kind: z.literal('chat'), position, value: chatSchema }),
  z.object({
    kind: z.literal('selection'),
    value: z.object({
      projectId: z.string(),
      chatId: z.string(),
      provider: providerSchema.optional(),
    }),
  }),
])

export type WorkspaceRecord = z.infer<typeof workspaceRecordSchema>

export function workspaceRecordKey(record: WorkspaceRecord) {
  return record.kind === 'selection' ? 'selection' : `${record.kind}:${record.value.id}`
}

export function importWorkspaceRecords(raw: string | null): WorkspaceRecord[] {
  return workspaceRecords(raw === null ? initialWorkspace : readWorkspaceSnapshot(raw))
}

export function workspaceRecords({ projects, chats, projectId, chatId, provider }: WorkspaceSnapshot): WorkspaceRecord[] {
  return [
    ...projects.map((value, position) => ({ kind: 'project' as const, value, position })),
    ...chats.map((value, position) => ({ kind: 'chat' as const, value, position })),
    { kind: 'selection', value: { projectId, chatId, provider } },
  ]
}


export function workspaceSnapshot(records: WorkspaceRecord[]): WorkspaceSnapshot {
  const projects = records.filter((row) => row.kind === 'project')
    .sort((a, b) => a.position - b.position).map(({ value }) => value)
  const chats = records.filter((row) => row.kind === 'chat')
    .sort((a, b) => a.position - b.position).map(({ value }) => value)
  const selection = records.find((row) => row.kind === 'selection')
  return selection && projects.length ? { ...selection.value, projects, chats } : initialWorkspace
}
