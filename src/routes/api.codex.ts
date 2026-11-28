import { createFileRoute } from '@tanstack/react-router'
import { handleCodexAccount } from '../codex.server'

export const Route = createFileRoute('/api/codex')({
  server: { handlers: { POST: ({ request }) => handleCodexAccount(request) } },
})
