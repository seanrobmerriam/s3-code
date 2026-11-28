import { createFileRoute } from '@tanstack/react-router'
import { handleFiles } from '../files.server'

export const Route = createFileRoute('/api/files')({
  server: { handlers: { POST: ({ request }) => handleFiles(request) } },
})
