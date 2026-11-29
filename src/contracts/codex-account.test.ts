import { afterEach, expect, it, vi } from 'vitest'
import { updateCodexAccount } from '../codex.server'

const { request } = vi.hoisted(() => ({ request: vi.fn() }))

vi.mock('node:child_process', async () => {
  const { PassThrough } = await import('node:stream')
  const { EventEmitter } = await import('node:events')
  return {
    spawn: () => Object.assign(new EventEmitter(), {
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      exitCode: 0,
    }),
  }
})

vi.mock('@agentclientprotocol/sdk', () => ({
  PROTOCOL_VERSION: 1,
  ndJsonStream: vi.fn(),
  ClientApp: class {
    onRequest() { return this }
    onNotification() { return this }
    connect() { return { agent: { request }, close: vi.fn() } }
  },
}))

afterEach(() => request.mockReset())

it('checks Codex account status and authenticates only on sign-in', async () => {
  request.mockResolvedValueOnce({}).mockResolvedValueOnce({ type: 'none' })
  const signal = new AbortController().signal
  expect(await updateCodexAccount('status', signal)).toEqual({ ok: true, data: { connected: false } })
  expect(request).not.toHaveBeenCalledWith('authenticate', expect.anything())

  request.mockResolvedValueOnce({}).mockResolvedValueOnce({}).mockResolvedValueOnce({ type: 'chat-gpt' })
  expect(await updateCodexAccount('login', signal)).toEqual({ ok: true, data: { connected: true } })
  expect(request).toHaveBeenCalledWith('authenticate', { methodId: 'chat-gpt' })
})

it('returns a provider failure without exposing the adapter error', async () => {
  request.mockRejectedValueOnce(new Error('private adapter error'))
  expect(await updateCodexAccount('status', new AbortController().signal)).toEqual({
    ok: false, code: 'provider_failure', message: 'Could not check Codex sign-in. Try again.',
  })
})

it('returns a terminal failure frame for an unsigned Codex session', async () => {
  const { streamCodexReply } = await import('../codex.server')
  request.mockResolvedValueOnce({}).mockResolvedValueOnce({ type: 'none' })
  const response = streamCodexReply(new Request('http://127.0.0.1:3000/api/chat'), [
    { role: 'user', content: 'Hello' },
  ])
  expect(response.headers.get('content-type')).toContain('application/x-ndjson')
  expect(JSON.parse((await response.text()).trim())).toEqual({
    type: 'failure', message: 'Select Sign in with ChatGPT before sending a Codex message.',
  })
})
