import type { Message, Provider } from './contracts/chat'

export async function streamReply(messages: Message[], provider: Provider, onText: (text: string) => void, signal: AbortSignal) {
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Chat-Provider': provider },
    body: JSON.stringify(messages),
    signal,
  })
  if (!response.ok || !response.body) throw new Error(await response.text())

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let pending = ''
  let text = ''
  let completed = false
  try {
    while (!completed) {
      const { value, done } = await reader.read()
      const lines = (pending + (value ?? '')).split(/\r?\n/)
      pending = done ? '' : lines.pop() ?? ''
      for (const line of lines) {
        if (!line.startsWith('data:')) continue
        const data = line.slice(5).trim()
        if (data === '[DONE]') {
          completed = true
          break
        }
        const event = JSON.parse(data)
        if (event.error) throw new Error(event.error.message || 'The model reported an error.')
        const choice = event.choices?.[0]
        const content = choice?.delta?.content
        if (typeof content === 'string' && content) {
          text += content
          onText(text)
        }
      }
      if (done) break
    }
    if (!text && !signal.aborted) throw new Error('The model returned an empty reply.')
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
