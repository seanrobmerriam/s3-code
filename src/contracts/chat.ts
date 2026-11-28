import { z } from 'zod'

export const providerSchema = z.enum(['endpoint', 'codex'])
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
