import { Dialog } from '@ark-ui/react/dialog'
import { Portal } from '@ark-ui/react/portal'
import { useRef, useState, type FormEvent } from 'react'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { fileActionMutationOptions } from './workspace.queries'

export function FileActionDialog({ action, file, onCancel, onSuccess }: {
  action: 'rename' | 'delete'
  file: { name: string; segments: string[]; kind: 'file' | 'directory' }
  onCancel: () => void
  onSuccess: (name?: string) => void
}) {
  const [name, setName] = useState(file.name)
  const [error, setError] = useState('')
  const mutation = useMutation(fileActionMutationOptions(useQueryClient()))
  const pending = mutation.isPending
  const input = useRef<HTMLInputElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const renaming = action === 'rename'
  const entryName = file.kind === 'directory' ? 'folder' : 'file'
  const invalid = renaming && (!name.trim() || name === file.name)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (pending || invalid) return
    setError('')
    try {
      const entry = { segments: file.segments, kind: file.kind }
      await mutation.mutateAsync(renaming ? { ...entry, action, name } : { ...entry, action })
      onSuccess(renaming ? name : undefined)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not complete the file action.')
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
