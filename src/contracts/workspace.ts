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

const searchId = projectSchema.shape.id.optional().catch(undefined)
export const workspaceSearchSchema = z.object({ project: searchId, chat: searchId })
export type WorkspaceSearch = z.input<typeof workspaceSearchSchema>

export function resolveWorkspaceSelection(workspace: WorkspaceSnapshot, search: WorkspaceSearch) {
  const legacy = search.project === undefined && search.chat === undefined
  const chat = workspace.chats.find(({ id }) => id === (legacy ? workspace.chatId : search.chat))
  const projectId = legacy ? workspace.projectId : search.project ?? chat?.project
  const project = workspace.projects.find(({ id }) => id === projectId)
  return project && chat?.project === project.id
    ? { project: project.id, chat: chat.id }
    : { project: project?.id ?? workspace.projects[0].id }
}

export const workspaceNameSchema = z.string().trim()
  .min(1, 'Enter a name.')
  .max(60, 'Use 60 characters or fewer.')
