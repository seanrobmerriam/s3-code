import { z } from 'zod'
import { textLines } from './chat-stream'
import type { ChatFrame } from './contracts/chat'

const encoder = new TextEncoder()
const endpointEvent = z.union([
  z.object({ error: z.object({ message: z.string().optional() }) }),
  z.object({ choices: z.array(z.object({
    delta: z.object({ content: z.string().nullish() }).optional(),
  })) }),
])

export function encodeChatFrame(frame: ChatFrame) {
  return encoder.encode(JSON.stringify(frame) + '\n')
}

export function chatStreamResponse(body: ReadableStream<Uint8Array>) {
  return new Response(body, {
    headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store, no-transform' },
  })
}

export function normalizeEndpointReply(body: ReadableStream<Uint8Array>) {
  let data: string[] = []
  function frame(): ChatFrame | undefined {
    const event = data.join('\n').trim()
    data = []
    if (!event) return
    if (event === '[DONE]') return { type: 'complete' }
    try {
      const value = endpointEvent.parse(JSON.parse(event))
      if ('error' in value) {
        return { type: 'failure', message: value.error.message || 'The model reported an error.' }
      }
      const text = value.choices[0]?.delta?.content
      if (text) return { type: 'delta', text }
    } catch {
      return { type: 'failure', message: 'The model returned invalid stream data.' }
    }
  }

  return textLines(body).pipeThrough(new TransformStream<string, Uint8Array>({
    transform(line, controller) {
      if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''))
      if (line !== '') return
      const result = frame()
      if (!result) return
      controller.enqueue(encodeChatFrame(result))
      if (result.type !== 'delta') controller.terminate()
    },
    flush(controller) {
      const result = frame()
      if (result) controller.enqueue(encodeChatFrame(result))
      if (!result || result.type === 'delta') {
        controller.enqueue(encodeChatFrame({ type: 'failure', message: 'The model stream ended before it completed.' }))
      }
    },
  }))
}
