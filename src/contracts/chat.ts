import { z } from 'zod'

export const providerSchema = z.enum(['endpoint', 'codex'])
export const defaultProvider = 'codex' satisfies z.infer<typeof providerSchema>
export const messageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string(),
})

export const chatRequestSchema = z.object({
  provider: providerSchema,
  messages: z.array(messageSchema.extend({ content: z.string().max(50000) }))
    .min(1)
    .max(200)
    .refine((messages) => messages.at(-1)?.role === 'user', 'A user message is required'),
})

export type Provider = z.infer<typeof providerSchema>
export type Message = z.infer<typeof messageSchema>

export const chatFrameSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('delta'), text: z.string().min(1) }),
  z.object({ type: z.literal('complete') }),
  z.object({ type: z.literal('failure'), message: z.string().min(1) }),
])

export type ChatFrame = z.infer<typeof chatFrameSchema>
