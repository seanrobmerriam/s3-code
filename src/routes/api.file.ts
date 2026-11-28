import { createFileRoute } from '@tanstack/react-router'
import { handleFile } from '../files.server'

export const Route = createFileRoute('/api/file')({
  server: { handlers: { POST: ({ request }) => handleFile(request) } },
})
