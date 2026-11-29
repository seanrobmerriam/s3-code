import { z } from 'zod'
import { workspaceSearchSchema } from './workspace'

export const pathSegmentSchema = z.string().min(1)
  .refine((part) => part !== '.' && part !== '..' && !part.includes('/') && !part.includes('\0'),
    'Enter a single file or folder name.')
export const pathSegmentsSchema = z.array(pathSegmentSchema).max(128)
export const fileVersionSchema = z.string().regex(/^[a-f0-9]{64}$/)
export const entryKindSchema = z.enum(['directory', 'file'])

const entry = z.object({ segments: pathSegmentsSchema.min(1) })
const selectableEntry = entry.extend({ kind: entryKindSchema.optional() })

export const readFileRequestSchema = entry
export const saveFileRequestSchema = entry.extend({
  text: z.string().refine((text) => !text.includes('\0')),
  version: fileVersionSchema,
})

const revealCommand = selectableEntry.extend({ action: z.literal('reveal') })
export const fileRenameNameSchema = pathSegmentSchema.refine((name) => name.trim().length > 0, 'Enter a file or folder name.')
const renameCommand = selectableEntry.extend({
  action: z.literal('rename'),
  name: fileRenameNameSchema,
})
const deleteCommand = selectableEntry.extend({ action: z.literal('delete') })

export const fileActionSchema = z.discriminatedUnion('action', [revealCommand, renameCommand, deleteCommand])
export const fileCommandSchema = z.discriminatedUnion('action', [
  readFileRequestSchema.extend({ action: z.literal('read') }),
  saveFileRequestSchema.extend({ action: z.literal('save') }),
  revealCommand, renameCommand, deleteCommand,
])
export type FileAction = z.input<typeof fileActionSchema>

export const fileSnapshotSchema = z.object({ text: z.string(), version: fileVersionSchema })
export const fileSaveResultSchema = fileSnapshotSchema.pick({ version: true })

export const directoryRequestSchema = z.object({ segments: pathSegmentsSchema })
export const directoryEntrySchema = z.object({
  name: pathSegmentSchema,
  kind: z.enum(['directory', 'file', 'link']),
})
export const directoryListingSchema = z.object({
  name: z.string(),
  entries: z.array(directoryEntrySchema),
})

export type DirectoryEntry = z.infer<typeof directoryEntrySchema>
export type FileCommand = z.input<typeof fileCommandSchema>

export type SaveFileRequest = z.input<typeof saveFileRequestSchema>


export const fileSortSchema = z.enum(['name-asc', 'name-desc', 'kind-asc', 'kind-desc'])
export const filesSearchSchema = workspaceSearchSchema.extend({
  dir: pathSegmentsSchema.default([]).catch([]),
  filter: z.string().max(255).default('').catch(''),
  sort: fileSortSchema.default('name-asc').catch('name-asc'),
})
