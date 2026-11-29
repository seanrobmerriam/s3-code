import { useQuery } from '@tanstack/react-query'
import { Link, getRouteApi, useBlocker } from '@tanstack/react-router'
import { lazy, Suspense, useState } from 'react'
import { fileSortSchema } from '../contracts/files'
import { directoryQueryOptions } from '../workspace.queries'
import { FilesTable } from './files-table'

const route = getRouteApi('/files')
const FileEditor = lazy(() => import('./file-editor'))

export function FilesBrowser() {
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const listing = useQuery(directoryQueryOptions(search.dir))
  const [editor, setEditor] = useState<string[]>()
  const [protectedFile, setProtectedFile] = useState(false)
  const [switchBlocked, setSwitchBlocked] = useState(false)
  const editorPath = editor && JSON.stringify(editor)

  const blocker = useBlocker({
    shouldBlockFn: ({ next }) => protectedFile && next.routeId !== '/files',
    enableBeforeUnload: protectedFile,
    withResolver: true,
  })

  function openFile(segments: string[]) {
    if (JSON.stringify(segments) === editorPath) return
    if (protectedFile) setSwitchBlocked(true)
    else setEditor(segments)
  }

  return (
    <main className="files-page">
      <header className="files-page-heading">
        <div>
          <Link to="/" search={{ project: search.project, chat: search.chat }}>Workspace</Link>
          <h1>Files</h1>
        </div>
        <div className="files-page-controls">
          <label>Filter by name
            <input value={search.filter} maxLength={255} onChange={(event) => {
              void navigate({ search: (previous) => ({ ...previous, filter: event.target.value }), replace: true })
            }} />
          </label>
          <label>Sort by
            <select value={search.sort} onChange={(event) => {
              const sort = fileSortSchema.parse(event.target.value)
              void navigate({ search: (previous) => ({ ...previous, sort }) })
            }}>
              <option value="name-asc">Name A–Z</option>
              <option value="name-desc">Name Z–A</option>
              <option value="kind-asc">Type A–Z</option>
              <option value="kind-desc">Type Z–A</option>
            </select>
          </label>
        </div>
      </header>
      <nav aria-label="Folder path" className="files-page-path">
        <Link to="/files" search={{ ...search, dir: [], filter: '' }}>{listing.data?.name ?? 'Root'}</Link>
        {search.dir.map((segment, index) => (
          <span key={index}> / <Link to="/files" search={{ ...search, dir: search.dir.slice(0, index + 1), filter: '' }}>{segment}</Link></span>
        ))}
      </nav>
      {listing.isPending && <p role="status">Loading files…</p>}
      {listing.isError && <p role="alert">{listing.error.message} <button type="button" onClick={() => void listing.refetch()}>Retry</button></p>}
      {listing.data && <FilesTable search={search} entries={listing.data.entries} editorPath={editorPath} onOpenFile={openFile} />}
      {editor && (
        <Suspense fallback={<p role="status">Opening editor…</p>}>
          <FileEditor key={editorPath} segments={editor} switchBlocked={switchBlocked}
            onClose={() => { setEditor(undefined); setSwitchBlocked(false) }}
            onProtectedChange={(value) => {
              setProtectedFile(value)
              if (!value) setSwitchBlocked(false)
            }} />
        </Suspense>
      )}
      {blocker.status === 'blocked' && (
        <div className="files-leave-warning" role="alert">
          Leave Files and discard unsaved edits?
          <button type="button" onClick={blocker.reset}>Keep editing</button>
          <button type="button" onClick={blocker.proceed}>Discard and leave</button>
        </div>
      )}
    </main>
  )
}
