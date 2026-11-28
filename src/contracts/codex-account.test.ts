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
