import { Dialog } from '@ark-ui/react/dialog'
import { Portal } from '@ark-ui/react/portal'
import { useRef, useState, type FormEvent } from 'react'

type FileAction = 'rename' | 'delete'

export async function runFileAction(action: FileAction | 'reveal', segments: string[], name?: string, kind: 'file' | 'directory' = 'file') {
  const response = await fetch('/api/file', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, segments, name, kind }),
  })
  if (!response.ok) throw new Error(await response.text())
}

export function FileActionDialog({ action, file, onCancel, onSuccess }: {
  action: FileAction
  file: { name: string; segments: string[]; kind: 'file' | 'directory' }
  onCancel: () => void
  onSuccess: (name?: string) => void
}) {
  const [name, setName] = useState(file.name)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const renaming = action === 'rename'
  const entryName = file.kind === 'directory' ? 'folder' : 'file'
  const invalid = renaming && (!name.trim() || name === file.name)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (pending || invalid) return
    setError('')
    setPending(true)
    try {
      const newName = renaming ? name : undefined
      await runFileAction(action, file.segments, newName, file.kind)
      onSuccess(newName)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not complete the file action.')
      setPending(false)
    }
  }

  return (
    <Dialog.Root open initialFocusEl={() => renaming ? input.current : cancel.current}
      onOpenChange={({ open }) => { if (!open && !pending) onCancel() }}>
      <Portal>
        <Dialog.Backdrop className="scrim file-action-scrim" />
        <Dialog.Positioner className="project-position file-action-position">
          <Dialog.Content className="project-dialog file-action-dialog">
            <Dialog.Title>{renaming ? 'Rename' : 'Delete'} {entryName}</Dialog.Title>
            <form onSubmit={(event) => void submit(event)}>
              {renaming ? (
                <>
                  <label htmlFor="file-new-name">{file.kind === 'directory' ? 'Folder name' : 'File name'}</label>
                  <input ref={input} id="file-new-name" value={name} required disabled={pending}
                    onChange={(event) => setName(event.target.value)} />
                </>
              ) : <Dialog.Description>Move <strong>{file.name}</strong> to the trash?</Dialog.Description>}
              {error && <p className="error" role="alert">{error}</p>}
              <div className="dialog-actions">
                <Dialog.CloseTrigger ref={cancel} disabled={pending}>Cancel</Dialog.CloseTrigger>
                <button type="submit" className={renaming ? undefined : 'file-delete-button'} disabled={pending || invalid}>
                  {renaming ? (pending ? 'Renaming…' : 'Rename') : (pending ? 'Deleting…' : 'Delete')}
                </button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  )
}
