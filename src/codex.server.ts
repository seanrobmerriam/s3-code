import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { Readable, Writable } from 'node:stream'
import { ClientApp, PROTOCOL_VERSION, ndJsonStream, type ClientContext, type PromptResponse } from '@agentclientprotocol/sdk'
import { chatStreamResponse, encodeChatFrame } from './chat-stream.server'
import type { ChatFrame, Message } from './contracts/chat'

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

export async function updateCodexAccount(action: 'status' | 'login', requestSignal: AbortSignal) {
  if (action === 'login' && loginPending) {
    return { ok: false, code: 'conflict', message: 'A sign-in is already in progress.' } as const
  }
  if (action === 'login') loginPending = true
  try {
    const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(action === 'login' ? 300000 : 30000)])
    const connected = await withCodex(signal, async (agent) => {
      if (action === 'login') await agent.request('authenticate', { methodId: 'chat-gpt' })
      return signedIn(agent)
    })
    return { ok: true, data: { connected } } as const
  } catch {
    return {
      ok: false, code: 'provider_failure',
      message: action === 'login'
        ? 'Codex sign-in did not complete. Try again or run codex login in your terminal.'
        : 'Could not check Codex sign-in. Try again.',
    } as const
  } finally {
    if (action === 'login') loginPending = false
  }
}

export function streamCodexReply(request: Request, messages: Message[]) {
  if (promptPending) return new Response('Codex is already replying in another tab.', { status: 409 })
  promptPending = true
  const streamAbort = new AbortController()
  const signal = AbortSignal.any([request.signal, streamAbort.signal, AbortSignal.timeout(180000)])
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      function emit(frame: ChatFrame) {
        if (signal.aborted) return
        if ((controller.desiredSize ?? 0) < -256) {
          streamAbort.abort()
          return
        }
        controller.enqueue(encodeChatFrame(frame))
      }
      try {
        const final = await withCodex<ChatFrame>(signal, async (agent) => {
          if (!await signedIn(agent)) {
            return { type: 'failure', message: 'Select Sign in with ChatGPT before sending a Codex message.' } as const
          }
          const { sessionId } = await agent.request('session/new', { cwd: process.cwd(), mcpServers: [] })
          await agent.request('session/set_mode', { sessionId, modeId: 'read-only' })
          const prior = messages.slice(0, -1)
          const prompt = [
            ...(prior.length ? [{ type: 'text' as const, text: `Previous conversation for context (JSON):\n${JSON.stringify(prior)}` }] : []),
            { type: 'text' as const, text: messages[messages.length - 1].content },
          ]
          const result = await agent.request<PromptResponse>('session/prompt', { sessionId, prompt })
          return result.stopReason === 'refusal'
            ? { type: 'failure', message: 'Codex declined this request.' }
            : { type: 'complete' }
        }, (text) => { if (text) emit({ type: 'delta', text }) })
        emit(final)
      } catch {
        if (!request.signal.aborted && !streamAbort.signal.aborted) {
          const message = signal.aborted ? 'The Codex reply timed out.' : 'Codex could not complete the reply. Check your connection and sign-in.'
          controller.enqueue(encodeChatFrame({ type: 'failure', message }))
        }
      } finally {
        promptPending = false
        try { controller.close() } catch { /* The response reader already closed. */ }
      }
    },
    cancel() { streamAbort.abort() },
  })
  return chatStreamResponse(stream)
}
