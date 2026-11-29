import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { codexSignInMutationOptions, codexStatusQuery } from '../workspace.queries'

export function CodexAccount() {
  const queryClient = useQueryClient()
  const status = useQuery(codexStatusQuery)
  const signIn = useMutation(codexSignInMutationOptions(queryClient))
  const active = useRef<AbortController | null>(null)

  useEffect(() => () => active.current?.abort(), [])

  function login() {
    const controller = new AbortController()
    active.current = controller
    signIn.mutate(controller.signal)
  }

  const error = signIn.error ?? (signIn.isIdle ? status.error : null)
  return (
    <div className="codex-account">
      {status.data?.connected ? <span role="status">ChatGPT connected</span> :
        <button type="button" className="codex-signin" disabled={signIn.isPending || status.isPending} onClick={login}>
          {signIn.isPending ? 'Waiting for ChatGPT…' : status.isPending ? 'Checking sign-in…' : 'Sign in with ChatGPT'}
        </button>}
      {error && <small className="error" role="alert">{error.message}</small>}
    </div>
  )
}
