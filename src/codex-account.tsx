import { useEffect, useRef, useState } from 'react'
import { codexStatusSchema } from './contracts/codex'

export function CodexAccount() {
  const [connected, setConnected] = useState(false)
  const [pending, setPending] = useState<'status' | 'login' | null>('status')
  const [error, setError] = useState('')
  const active = useRef<AbortController | null>(null)

  async function update(action: 'status' | 'login') {
    active.current?.abort()
    const controller = new AbortController()
    active.current = controller
    setPending(action)
    setError('')
    try {
      const response = await fetch('/api/codex', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
        signal: controller.signal,
      })
      if (!response.ok) throw new Error(await response.text())
      const result = codexStatusSchema.parse(await response.json())
      if (!controller.signal.aborted) {
        setConnected(result.connected)
        if (action === 'login' && !result.connected) setError('ChatGPT sign-in did not complete.')
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(failure instanceof Error ? failure.message : 'Could not connect to Codex.')
      }
    } finally {
      if (!controller.signal.aborted) setPending(null)
    }
  }

  useEffect(() => {
    void update('status')
    return () => active.current?.abort()
  }, [])

  return (
    <div className="codex-account">
      {connected ? <span role="status">ChatGPT connected</span> :
        <button type="button" className="codex-signin" disabled={pending !== null} onClick={() => void update('login')}>
          {pending === 'login' ? 'Waiting for ChatGPT…' : pending === 'status' ? 'Checking sign-in…' : 'Sign in with ChatGPT'}
        </button>}
      {error && <small className="error" role="alert">{error}</small>}
    </div>
  )
}
