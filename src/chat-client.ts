import { readChatReply } from './chat-stream'
import type { Message, Provider } from './contracts/chat'

export async function streamReply(messages: Message[], provider: Provider, onText: (text: string) => void, signal: AbortSignal) {
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Chat-Provider': provider },
    body: JSON.stringify(messages),
    signal,
  })
  if (!response.ok || !response.body) throw new Error(await response.text())

  await readChatReply(response.body, onText, signal)
}
