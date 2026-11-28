import { z } from 'zod'
import { pathSegmentsSchema } from './files'

const dimension = z.number().int().min(1).max(500)
const size = { cols: dimension, rows: dimension }
const id = z.string().min(1)

export const terminalCommandSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start'), segments: pathSegmentsSchema.default([]), ...size }),
  z.object({ action: z.literal('write'), id, data: z.string().max(65536) }),
  z.object({ action: z.literal('resize'), id, ...size }),
])

export type TerminalCommand = z.input<typeof terminalCommandSchema>
