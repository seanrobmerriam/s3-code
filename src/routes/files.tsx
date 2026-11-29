import { Link, createFileRoute } from '@tanstack/react-router'
import { FilesBrowser } from '../components/files-browser'
import { filesSearchSchema } from '../contracts/files'
import { directoryQueryOptions } from '../workspace.queries'

export const Route = createFileRoute('/files')({
  validateSearch: filesSearchSchema,
  loaderDeps: ({ search }) => ({ dir: search.dir }),
  loader: async ({ context, deps }) => {
    if (!import.meta.env.SSR) {
      await context.queryClient.ensureQueryData({ ...directoryQueryOptions(deps.dir), revalidateIfStale: true })
    }
  },
  component: FilesBrowser,
  errorComponent: ({ reset }) => (
    <main className="files-page">
      <Link to="/" className="terminal-trigger">Back to workspace</Link>
      <p role="alert">Could not load this directory.</p>
      <button type="button" className="terminal-trigger" onClick={reset}>Retry</button>
    </main>
  ),
})
