import { z } from 'zod'

export const pathSegmentSchema = z.string().min(1)
  .refine((part) => part !== '.' && part !== '..' && !part.includes('/') && !part.includes('\0'))
export const pathSegmentsSchema = z.array(pathSegmentSchema).max(128)
export const fileVersionSchema = z.string().regex(/^[a-f0-9]{64}$/)
export const entryKindSchema = z.enum(['directory', 'file'])

const entry = z.object({ segments: pathSegmentsSchema.min(1) })
const selectableEntry = entry.extend({ kind: entryKindSchema.optional() })

export const fileCommandSchema = z.discriminatedUnion('action', [
  entry.extend({ action: z.literal('read') }),
  entry.extend({
    action: z.literal('save'),
    text: z.string().refine((text) => !text.includes('\0')),
    version: fileVersionSchema,
  }),
  selectableEntry.extend({ action: z.literal('reveal') }),
  selectableEntry.extend({
    action: z.literal('rename'),
    name: pathSegmentSchema.refine((name) => name.trim().length > 0),
  }),
  selectableEntry.extend({ action: z.literal('delete') }),
])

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
