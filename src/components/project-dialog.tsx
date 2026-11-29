import { Dialog } from '@ark-ui/react/dialog'
import { Portal } from '@ark-ui/react/portal'
import { useForm } from '@tanstack/react-form'
import { useSelector } from '@tanstack/react-store'
import { IconPlus } from '@tabler/icons-react'
import { useId, useState } from 'react'
import { workspaceNameSchema } from '../contracts/workspace'
import { FieldError } from './ui/field-error'

export function ProjectDialog({ onAdd, disabled }: {
  onAdd: (name: string) => Promise<boolean>
  disabled: boolean
}) {
  const [open, setOpen] = useState(false)
  const fieldId = useId()
  const form = useForm({
    defaultValues: { name: '' },
    onSubmit: async ({ value }) => {
      if (await onAdd(workspaceNameSchema.parse(value.name))) {
        form.reset()
        setOpen(false)
      }
    },
  })
  const submitting = useSelector(form.store, (state) => state.isSubmitting)

  return (
    <Dialog.Root open={open} onOpenChange={({ open: nextOpen }) => {
      if (submitting) return
      setOpen(nextOpen)
      if (!nextOpen) form.reset()
    }}>
      <Dialog.Trigger className="icon-button add-project" aria-label="Add project" disabled={disabled}><IconPlus size={16} /></Dialog.Trigger>
      <Portal>
        <Dialog.Backdrop className="scrim" />
        <Dialog.Positioner className="project-position">
          <Dialog.Content className="project-dialog">
            <Dialog.Title>New project</Dialog.Title>
            <form onSubmit={(event) => { event.preventDefault(); void form.handleSubmit() }}>
              <form.Field name="name" validators={{ onChange: workspaceNameSchema, onSubmit: workspaceNameSchema }}>
                {(field) => (
                  <>
                    <label htmlFor={fieldId}>Project name</label>
                    <input id={fieldId} value={field.state.value} maxLength={60} required disabled={submitting}
                      aria-invalid={!!field.state.meta.errors.length} aria-describedby={field.state.meta.errors.length ? `${fieldId}-error` : undefined}
                      onBlur={field.handleBlur} onChange={(event) => field.handleChange(event.target.value)} />
                    <FieldError id={`${fieldId}-error`} errors={field.state.meta.errors} />
                  </>
                )}
              </form.Field>
              <form.Subscribe selector={(state) => state.canSubmit && !!state.values.name.trim()}>
                {(canSubmit) => (
                  <div className="dialog-actions">
                    <Dialog.CloseTrigger disabled={submitting}>Cancel</Dialog.CloseTrigger>
                    <button type="submit" disabled={submitting || !canSubmit}>Create project</button>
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
