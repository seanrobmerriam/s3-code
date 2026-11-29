import { Dialog } from '@ark-ui/react/dialog'
import { Portal } from '@ark-ui/react/portal'
import { useForm } from '@tanstack/react-form'
import { useSelector } from '@tanstack/react-store'
import { useId, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { fileRenameNameSchema } from '../contracts/files'
import { FieldError } from './ui/field-error'
import { fileActionMutationOptions } from '../workspace.queries'

export function FileActionDialog({ action, file, onCancel, onSuccess }: {
  action: 'rename' | 'delete'
  file: { name: string; segments: string[]; kind: 'file' | 'directory' }
  onCancel: () => void
  onSuccess: (name?: string) => void
}) {
  const fieldId = useId()
  const [error, setError] = useState('')
  const mutation = useMutation(fileActionMutationOptions(useQueryClient()))
  const input = useRef<HTMLInputElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const renaming = action === 'rename'
  const entryName = file.kind === 'directory' ? 'folder' : 'file'
  const form = useForm({
    defaultValues: { name: file.name },
    onSubmit: async ({ value: { name } }) => {
      if (renaming && (name === file.name || !fileRenameNameSchema.safeParse(name).success)) return
      setError('')
      try {
        const entry = { segments: file.segments, kind: file.kind }
        await mutation.mutateAsync(renaming ? { ...entry, action, name } : { ...entry, action })
        onSuccess(renaming ? name : undefined)
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : 'Could not complete the file action.')
      }
    },
  })
  const pending = useSelector(form.store, (state) => state.isSubmitting)

  return (
    <Dialog.Root open initialFocusEl={() => renaming ? input.current : cancel.current}
      onOpenChange={({ open }) => { if (!open && !pending) onCancel() }}>
      <Portal>
        <Dialog.Backdrop className="scrim file-action-scrim" />
        <Dialog.Positioner className="project-position file-action-position">
          <Dialog.Content className="project-dialog file-action-dialog">
            <Dialog.Title>{renaming ? 'Rename' : 'Delete'} {entryName}</Dialog.Title>
            <form onSubmit={(event) => { event.preventDefault(); void form.handleSubmit() }}>
              {renaming ? (
                <form.Field name="name" validators={{ onChange: fileRenameNameSchema, onSubmit: fileRenameNameSchema }}>
                  {(field) => <>
                    <label htmlFor={fieldId}>{file.kind === 'directory' ? 'Folder name' : 'File name'}</label>
                    <input ref={input} id={fieldId} value={field.state.value} required disabled={pending}
                      aria-invalid={!!field.state.meta.errors.length} aria-describedby={field.state.meta.errors.length ? `${fieldId}-error` : undefined}
                      onBlur={field.handleBlur} onChange={(event) => field.handleChange(event.target.value)} />
                    <FieldError id={`${fieldId}-error`} errors={field.state.meta.errors} />
                  </>}
                </form.Field>
              ) : <Dialog.Description>Move <strong>{file.name}</strong> to the trash?</Dialog.Description>}
              {error && <p className="error" role="alert">{error}</p>}
              <form.Subscribe selector={(state) => state.canSubmit && (!renaming || state.values.name !== file.name)}>
                {(canSubmit) => (
                  <div className="dialog-actions">
                    <Dialog.CloseTrigger ref={cancel} disabled={pending}>Cancel</Dialog.CloseTrigger>
                    <button type="submit" className={renaming ? undefined : 'file-delete-button'} disabled={pending || !canSubmit}>
                      {renaming ? (pending ? 'Renaming…' : 'Rename') : (pending ? 'Deleting…' : 'Delete')}
                    </button>
                  </div>
                )}
              </form.Subscribe>
            </form>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  )
}
