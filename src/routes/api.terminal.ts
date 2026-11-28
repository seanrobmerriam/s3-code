import { createFileRoute } from '@tanstack/react-router'
import { handleTerminal } from '../terminal.server'

export const Route = createFileRoute('/api/terminal')({
  server: { handlers: { POST: ({ request }) => handleTerminal(request) } },
})
