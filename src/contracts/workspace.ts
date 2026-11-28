import { z } from 'zod'
import { messageSchema, providerSchema } from './chat'

export const projectSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  provider: providerSchema.optional(),
})

export const chatSchema = z.object({
  id: z.string().min(1),
  project: projectSchema.shape.id,
  title: z.string(),
  provider: providerSchema.optional(),
  messages: z.array(messageSchema),
})

export const workspaceSnapshotSchema = z.object({
  projects: z.array(projectSchema).min(1),
  chats: z.array(chatSchema),
  projectId: z.string(),
  chatId: z.string(),
  provider: providerSchema.optional(),
}).refine(({ projects, chats }) => {
  const projectIds = new Set(projects.map(({ id }) => id))
  return projectIds.size === projects.length
    && new Set(chats.map(({ id }) => id)).size === chats.length
    && chats.every(({ project }) => projectIds.has(project))
}, 'Workspace records must have unique IDs and reference an existing project')

export type WorkspaceSnapshot = z.infer<typeof workspaceSnapshotSchema>
export type Project = z.infer<typeof projectSchema>
export type Chat = z.infer<typeof chatSchema>

export function readWorkspaceSnapshot(raw: string): WorkspaceSnapshot {
  return workspaceSnapshotSchema.parse(JSON.parse(raw))
}
