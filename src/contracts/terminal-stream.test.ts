import { expect, it, vi } from 'vitest'
import { handleTerminal } from '../terminal.server'
import { readTerminalStart } from './terminal'

const shell = vi.hoisted(() => ({
  kill: vi.fn(),
  onData: vi.fn(() => ({ dispose: vi.fn() })),
  onExit: vi.fn(() => ({ dispose: vi.fn() })),
}))
vi.mock('node-pty', () => ({ spawn: () => shell }))

it('validates terminal metadata and releases the PTY when the reader disconnects', async () => {
  const request = new Request('http://127.0.0.1:3000/api/terminal', {
    method: 'POST',
    headers: { origin: 'http://127.0.0.1:3000' },
    body: JSON.stringify({ action: 'start', cols: 80, rows: 24 }),
  })
  const response = await handleTerminal(request)
  expect(response.status).toBe(200)
  expect(readTerminalStart(response.headers).cwd).toBeTruthy()
  await response.body?.cancel()
  expect(shell.kill).toHaveBeenCalledOnce()
  expect(() => readTerminalStart(new Headers({
    'X-Terminal-Session': 'invalid',
    'X-Terminal-Cwd': '%ZZ',
  }))).toThrow('invalid session metadata')
})
