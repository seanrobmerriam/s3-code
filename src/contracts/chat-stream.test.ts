import { expect, it, vi } from 'vitest'
import { readChatReply } from '../chat-stream'
import { normalizeEndpointReply } from '../chat-stream.server'

function chunks(...parts: string[]) {
  const encoder = new TextEncoder()
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const part of parts) controller.enqueue(encoder.encode(part))
      controller.close()
    },
  })
}

it('normalizes split provider events and assembles reply text', async () => {
  const upstream = chunks('data: {"choices":[{"delta":{"content":"Hel', 'lo"}}]}\r', '\n\r\n',
    'data: {"choices":[{"delta":{"content":"!"}}]}\n\ndata: [DO', 'NE]\n\n')
  const onText = vi.fn()
  await readChatReply(normalizeEndpointReply(upstream), onText, new AbortController().signal)
  expect(onText.mock.calls).toEqual([['Hello'], ['Hello!']])
})

it('reports premature EOF and malformed provider data', async () => {
  const signal = new AbortController().signal
  const truncated = normalizeEndpointReply(chunks('data: {"choices":[{"delta":{"content":"partial"}}]}\n\n'))
  const onText = vi.fn()
  await expect(readChatReply(truncated, onText, signal)).rejects.toThrow('ended before it completed')
  expect(onText).toHaveBeenCalledWith('partial')
  await expect(readChatReply(normalizeEndpointReply(chunks('data: {bad}\n\n')), vi.fn(), signal))
    .rejects.toThrow('invalid stream data')
})

it('rejects invalid application frames and cancels a stopped reader', async () => {
  const signal = new AbortController().signal
  await expect(readChatReply(chunks('{"type":"delta","text":12}\n'), vi.fn(), signal))
    .rejects.toThrow('invalid stream data')

  const abort = new AbortController()
  const cancel = vi.fn()
  const reading = readChatReply(new ReadableStream({ cancel }), vi.fn(), abort.signal)
  abort.abort()
  await expect(reading).rejects.toMatchObject({ name: 'AbortError' })
  expect(cancel).toHaveBeenCalledOnce()
})
