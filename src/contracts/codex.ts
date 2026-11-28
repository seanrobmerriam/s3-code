import { z } from 'zod'

export const codexCommandSchema = z.object({ action: z.enum(['status', 'login']) })
export const codexStatusSchema = z.object({ connected: z.boolean() })
