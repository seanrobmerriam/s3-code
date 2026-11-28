import { randomUUID } from 'node:crypto'
import { spawn, type IPty } from 'node-pty'
import { terminalCommandSchema } from './contracts/terminal'
import { isLocalRequest } from './local.server'
import { resolveEntry, validPlatformSegments } from './workspace.server'

const sessions = new Map<string, IPty>()

export async function handleTerminal(request: Request) {
  if (!isLocalRequest(request)) return new Response('Forbidden', { status: 403 })
  const parsed = terminalCommandSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return new Response('Invalid terminal request.', { status: 400 })
  const input = parsed.data

  if (input.action === 'start') {
    const { segments } = input
    if (!validPlatformSegments(segments)) return new Response('Invalid terminal folder.', { status: 400 })
    let cwd: string
    try {
      cwd = (await resolveEntry(segments, 'directory')).path
    } catch {
      return new Response('The selected terminal folder is unavailable.', { status: 404 })
    }
    if (sessions.size >= 8) return new Response('Too many terminal sessions', { status: 429 })
    let shell: IPty
    try {
      shell = spawn(process.platform === 'win32' ? 'powershell.exe' : process.env.SHELL || '/bin/bash', [], {
        name: 'xterm-256color', cwd, cols: input.cols, rows: input.rows,
      })
    } catch {
      return new Response('Unable to start the local shell', { status: 500 })
    }
    const id = randomUUID()
    sessions.set(id, shell)
    const encoder = new TextEncoder()
    let cleanup: (kill?: boolean) => void
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const output = shell.onData((data) => {
          if ((controller.desiredSize ?? 0) < -256) {
            cleanup()
            return
          }
          controller.enqueue(encoder.encode(data))
        })
        const exit = shell.onExit(() => cleanup(false))
        cleanup = (kill = true) => {
          if (!sessions.delete(id)) return
          output.dispose()
          exit.dispose()
          request.signal.removeEventListener('abort', cleanupOnAbort)
          if (kill) {
            try { shell.kill() } catch { /* The child already exited. */ }
          }
          try { controller.close() } catch { /* The reader already canceled. */ }
        }
        const cleanupOnAbort = () => cleanup()
        request.signal.addEventListener('abort', cleanupOnAbort, { once: true })
        if (request.signal.aborted) cleanup()
      },
      cancel() { cleanup() },
    })
    return new Response(stream, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store, no-transform',
        'X-Terminal-Session': id,
        'X-Terminal-Cwd': encodeURIComponent(cwd),
      },
    })
  }

  const shell = sessions.get(input.id)
  if (!shell) return new Response('Session closed', { status: 404 })
  if (input.action === 'write') {
    shell.write(input.data)
  } else {
    shell.resize(input.cols, input.rows)
  }
  return new Response(null, { status: 204 })
}
