import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { Readable, Writable } from 'node:stream'
import { ClientApp, PROTOCOL_VERSION, ndJsonStream, type ClientContext, type PromptResponse } from '@agentclientprotocol/sdk'
import type { Message } from './contracts/chat'
import { codexCommandSchema } from './contracts/codex'
import { isLocalRequest } from './local.server'

const require = createRequire(import.meta.url)
let loginPending = false
let promptPending = false

async function withCodex<T>(signal: AbortSignal, run: (agent: ClientContext) => Promise<T>, onText?: (text: string) => void) {
  signal.throwIfAborted()
  const env = { ...process.env }
  delete env.OPENAI_API_KEY
  delete env.CODEX_API_KEY
  delete env.DEFAULT_AUTH_REQUEST
  delete env.MODEL_PROVIDER
  env.INITIAL_AGENT_MODE = 'read-only'
  env.CODEX_CONFIG = JSON.stringify({
    approval_policy: 'never',
    sandbox_mode: 'read-only',
    web_search: 'disabled',
    'features.shell_tool': false,
  })
  const child = spawn(process.execPath, [require.resolve('@agentclientprotocol/codex-acp')], {
    cwd: process.cwd(), env, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true,
  })
  const app = new ClientApp()
    .onRequest('session/request_permission', () => ({ outcome: { outcome: 'cancelled' } }))
    .onNotification('session/update', ({ params }) => {
      const { update } = params
      if (update.sessionUpdate === 'agent_message_chunk' && update.content.type === 'text') {
        onText?.(update.content.text)
      }
    })
  const connection = app.connect(ndJsonStream(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>))
  const abort = () => connection.close(signal.reason)
  child.on('error', (error) => connection.close(error))
  signal.addEventListener('abort', abort, { once: true })
  try {
    signal.throwIfAborted()
    await connection.agent.request('initialize', { protocolVersion: PROTOCOL_VERSION, clientCapabilities: {} })
    return await run(connection.agent)
  } finally {
    signal.removeEventListener('abort', abort)
    child.stdin.end()
    connection.close()
    // Give the adapter time to shut down its Codex process on stdin EOF.
    if (child.exitCode === null && child.signalCode === null) {
      const timer = setTimeout(() => child.kill(), 2000)
      timer.unref()
      child.once('exit', () => clearTimeout(timer))
    }
  }
}

async function signedIn(agent: ClientContext) {
  const status = await agent.request<{ type?: string }>('authentication/status', {})
  return status.type === 'chat-gpt'
}

export async function handleCodexAccount(request: Request) {
  if (!isLocalRequest(request)) return new Response('Forbidden', { status: 403 })
  const parsed = codexCommandSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return new Response('Invalid action', { status: 400 })
  const { action } = parsed.data
  if (action === 'login' && loginPending) return new Response('A sign-in is already in progress.', { status: 409 })
  if (action === 'login') loginPending = true
  try {
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(action === 'login' ? 300000 : 30000)])
    const connected = await withCodex(signal, async (agent) => {
      if (action === 'login') await agent.request('authenticate', { methodId: 'chat-gpt' })
      return signedIn(agent)
    })
    return Response.json({ connected }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return new Response(action === 'login'
      ? 'Codex sign-in did not complete. Try again or run codex login in your terminal.'
      : 'Could not check Codex sign-in. Try again.', { status: 502 })
  } finally {
    if (action === 'login') loginPending = false
  }
}

export function streamCodexReply(request: Request, messages: Message[]) {
  if (promptPending) return new Response('Codex is already replying in another tab.', { status: 409 })
  promptPending = true
  const streamAbort = new AbortController()
  const signal = AbortSignal.any([request.signal, streamAbort.signal, AbortSignal.timeout(180000)])
  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      function emit(data: string) {
        if (signal.aborted) return
        if ((controller.desiredSize ?? 0) < -256) {
          streamAbort.abort()
          return
        }
        controller.enqueue(encoder.encode(`data: ${data}\n\n`))
      }
      try {
        await withCodex(signal, async (agent) => {
          if (!await signedIn(agent)) {
            emit(JSON.stringify({ error: { message: 'Select Sign in with ChatGPT before sending a Codex message.' } }))
            return
          }
          const { sessionId } = await agent.request('session/new', { cwd: process.cwd(), mcpServers: [] })
          await agent.request('session/set_mode', { sessionId, modeId: 'read-only' })
          const prior = messages.slice(0, -1)
          const prompt = [
            ...(prior.length ? [{ type: 'text' as const, text: `Previous conversation for context (JSON):\n${JSON.stringify(prior)}` }] : []),
            { type: 'text' as const, text: messages[messages.length - 1].content },
          ]
          const result = await agent.request<PromptResponse>('session/prompt', { sessionId, prompt })
          if (result.stopReason === 'refusal') {
            emit(JSON.stringify({ error: { message: 'Codex declined this request.' } }))
          }
        }, (content) => emit(JSON.stringify({ choices: [{ delta: { content } }] })))
        emit('[DONE]')
      } catch {
        if (!request.signal.aborted && !streamAbort.signal.aborted) {
          const message = signal.aborted ? 'The Codex reply timed out.' : 'Codex could not complete the reply. Check your connection and sign-in.'
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ error: { message } })}\n\n`))
        }
      } finally {
        promptPending = false
        if (!streamAbort.signal.aborted || !request.signal.aborted) {
          try { controller.close() } catch { /* The response reader already closed. */ }
        }
      }
    },
    cancel() { streamAbort.abort() },
  })
  return new Response(stream, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store, no-transform' } })
}
