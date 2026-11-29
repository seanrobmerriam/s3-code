import { chatFrameSchema } from './contracts/chat'

export function textLines(body: ReadableStream<Uint8Array>) {
  const decoder = new TextDecoder()
  let pending = ''
  function emitLines(chunk: string, controller: TransformStreamDefaultController<string>) {
    const lines = (pending + chunk).split(/\r?\n/)
    pending = lines.pop() ?? ''
    for (const line of lines) controller.enqueue(line)
  }

  return body.pipeThrough(new TransformStream<Uint8Array, string>({
    transform(chunk, controller) {
      emitLines(decoder.decode(chunk, { stream: true }), controller)
    },
    flush(controller) {
      emitLines(decoder.decode(), controller)
      if (pending) controller.enqueue(pending)
    },
  }))
}

export async function readChatReply(
  body: ReadableStream<Uint8Array>, onText: (text: string) => void, signal: AbortSignal,
) {
  const reader = textLines(body).getReader()
  const abort = () => { void reader.cancel(signal.reason).catch(() => {}) }
  signal.addEventListener('abort', abort, { once: true })
  let text = ''
  try {
    while (true) {
      signal.throwIfAborted()
      const { done, value } = await reader.read()
      signal.throwIfAborted()
      if (done) throw new Error('The reply stream ended before it completed.')
      if (!value.trim()) continue
      const frame = chatFrameSchema.parse(JSON.parse(value))
      if (frame.type === 'failure') throw new Error(frame.message)
      if (frame.type === 'complete') {
        if (!text) throw new Error('The model returned an empty reply.')
        return
      }
      text += frame.text
      onText(text)
    }
  } catch (error) {
    if (error instanceof SyntaxError || (error instanceof Error && error.name === 'ZodError')) {
      throw new Error('The reply contained invalid stream data.')
    }
    throw error
  } finally {
    signal.removeEventListener('abort', abort)
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
