import { chatStreamResponse, normalizeEndpointReply } from './chat-stream.server'
import { chatRequestSchema, defaultProvider } from './contracts/chat'
import { streamCodexReply } from './codex.server'
import { isLocalRequest } from './local.server'

export async function handleChat(request: Request) {
  if (!isLocalRequest(request)) return new Response('Forbidden', { status: 403 })
  const parsed = chatRequestSchema.safeParse({
    messages: await request.json().catch(() => null),
    provider: request.headers.get('x-chat-provider') ?? defaultProvider,
  })
  if (!parsed.success) return new Response('Invalid conversation', { status: 400 })
  const { messages, provider } = parsed.data
  if (provider === 'codex') return streamCodexReply(request, messages)

  const base = (process.env.AI_BASE_URL || 'http://127.0.0.1:11434/v1').replace(/\/$/, '')
  const model = process.env.AI_MODEL || 'qwen2.5-coder:7b'
  try {
    const response = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(process.env.AI_API_KEY ? { Authorization: `Bearer ${process.env.AI_API_KEY}` } : {}),
      },
      body: JSON.stringify({ model, messages, stream: true }),
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(180000)]),
    })
    if (!response.ok || !response.body) {
      return new Response(`The model endpoint returned HTTP ${response.status}. Check AI_MODEL and your provider settings.`, { status: 502 })
    }
    return chatStreamResponse(normalizeEndpointReply(response.body))
  } catch {
    return new Response('Could not connect to the model. Start Ollama or configure AI_BASE_URL and AI_MODEL.', { status: 502 })
  }
}
