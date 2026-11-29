import { Dialog } from '@ark-ui/react/dialog'
import { Menu } from '@ark-ui/react/menu'
import { useForm } from '@tanstack/react-form'
import { useSelector } from '@tanstack/react-store'
import { Link } from '@tanstack/react-router'
import { Portal } from '@ark-ui/react/portal'
import { IconFolderPlus, IconPencil, IconSettings, IconTrash } from '@tabler/icons-react'
import { useId, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { Provider } from '../contracts/chat'
import { workspaceNameSchema, type Project, type WorkspaceSearch } from '../contracts/workspace'
import { FieldError } from './ui/field-error'

type Target = { id: string; kind: 'project' | 'chat' }
export type SidebarAction = 'settings' | 'move' | 'rename' | 'delete'
export type SidebarSelection = Target & { action: SidebarAction }
export type SidebarValues = { name: string; provider?: Provider; projectId: string }

export function SidebarMenus({ children, onAction }: {
  children: ReactNode
  onAction: (selection: SidebarSelection) => void
}) {
  const [trigger, setTrigger] = useState<string | null>(null)
  const isProject = trigger?.startsWith('project:') ?? false

  return (
    <Menu.Root lazyMount unmountOnExit positioning={{ strategy: 'fixed' }}
      onTriggerValueChange={({ value }) => setTrigger(value)}
      onSelect={({ value }) => {
        if (!trigger) return
        onAction({ kind: isProject ? 'project' : 'chat', id: trigger.slice(trigger.indexOf(':') + 1), action: value as SidebarAction })
      }}>
      {children}
      <Portal>
        <Menu.Positioner className="sidebar-menu-position">
          <Menu.Content className="file-menu">
            {isProject
              ? <Menu.Item value="settings"><IconSettings size={15} />Settings</Menu.Item>
              : <Menu.Item value="move"><IconFolderPlus size={15} />Add to Project</Menu.Item>}
            <Menu.Item value="rename"><IconPencil size={15} />Rename</Menu.Item>
            <Menu.Separator />
            <Menu.Item value="delete" className="file-menu-delete"><IconTrash size={15} />Delete</Menu.Item>
          </Menu.Content>
        </Menu.Positioner>
      </Portal>
    </Menu.Root>
  )
}

function openKeyboardMenu(event: KeyboardEvent<HTMLAnchorElement>) {
  if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
  event.preventDefault()
  const { left, bottom } = event.currentTarget.getBoundingClientRect()
  event.currentTarget.dispatchEvent(new MouseEvent('contextmenu', {
    bubbles: true, cancelable: true, clientX: left + 20, clientY: bottom,
  }))
}

export function SidebarRow({ id, kind, active, search, onSelect, children }: Target & {
  active: boolean
  search: WorkspaceSearch
  onSelect: () => void
  children: ReactNode
}) {
  return (
    <Menu.ContextTrigger asChild value={`${kind}:${id}`}>
      <Link to="/" search={search} className="side-row" data-active={active}
        activeOptions={{ exact: true, includeSearch: true, explicitUndefined: true }}
        aria-current={active ? 'true' : undefined} onKeyDown={openKeyboardMenu}
        onClick={(event) => {
          if (!event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) onSelect()
        }}>
        {children}
      </Link>
    </Menu.ContextTrigger>
  )
}

export function SidebarActionDialog({ selection, name, provider, projectId, projects, chatCount, onCancel, onSubmit }: {
  selection: SidebarSelection
  name: string
  provider?: Provider
  projectId?: string
  projects: Project[]
  chatCount: number
  onCancel: () => void
  onSubmit: (values: SidebarValues) => Promise<boolean>
}) {
  const fieldId = useId()
  const destinations = projects.filter((project) => project.id !== projectId)
  const { action, kind } = selection
  const deleting = action === 'delete'
  const moving = action === 'move'
  const settings = action === 'settings'
  const title = settings ? 'Project settings' : moving ? 'Add to project' : `${deleting ? 'Delete' : 'Rename'} ${kind}`
  const hasName = settings || action === 'rename'
  const form = useForm({
    defaultValues: { name, provider, projectId: destinations[0]?.id ?? '' } satisfies SidebarValues,
    onSubmit: async ({ value }) => {
      if (moving && !value.projectId) return
      await onSubmit({ ...value, name: hasName ? workspaceNameSchema.parse(value.name) : value.name })
    },
  })
  const pending = useSelector(form.store, (state) => state.isSubmitting)

  return (
    <Dialog.Root open role={deleting ? 'alertdialog' : 'dialog'} onOpenChange={({ open }) => { if (!open && !pending) onCancel() }}>
      <Portal>
        <Dialog.Backdrop className="scrim" />
        <Dialog.Positioner className="project-position">
          <Dialog.Content className="project-dialog sidebar-action-dialog">
            <Dialog.Title>{title}</Dialog.Title>
            <form onSubmit={(event) => { event.preventDefault(); void form.handleSubmit() }}>
              {hasName && <form.Field name="name" validators={{ onChange: workspaceNameSchema, onSubmit: workspaceNameSchema }}>
                {(field) => <>
                  <label htmlFor={fieldId}>{kind === 'project' ? 'Project name' : 'Chat name'}</label>
                  <input id={fieldId} value={field.state.value} maxLength={60} required disabled={pending}
                    aria-invalid={!!field.state.meta.errors.length} aria-describedby={field.state.meta.errors.length ? `${fieldId}-error` : undefined}
                    onBlur={field.handleBlur} onChange={(event) => field.handleChange(event.target.value)} />
                  <FieldError id={`${fieldId}-error`} errors={field.state.meta.errors} />
                </>}
              </form.Field>}
              {settings && <form.Field name="provider">
                {(field) => <div className="sidebar-action-field">
                  <label htmlFor={`${fieldId}-provider`}>Default provider for new chats</label>
                  <select id={`${fieldId}-provider`} value={field.state.value ?? ''} disabled={pending} onChange={(event) => {
                    const value = event.target.value
                    field.handleChange(value === 'codex' || value === 'endpoint' ? value : undefined)
                  }}>
                    <option value="">Use workspace default</option>
                    <option value="endpoint">Model endpoint</option>
                    <option value="codex">Codex</option>
                  </select>
                </div>}
              </form.Field>}
              {moving && (destinations.length ? <form.Field name="projectId">
                {(field) => <>
                  <Dialog.Description>Move <strong>{name}</strong> to another project.</Dialog.Description>
                  <label htmlFor={fieldId}>Project</label>
                  <select id={fieldId} value={field.state.value} disabled={pending} onChange={(event) => field.handleChange(event.target.value)}>
                    {destinations.map((project) => <option value={project.id} key={project.id}>{project.name}</option>)}
                  </select>
                </>}
              </form.Field> : <Dialog.Description>Create another project before moving this chat.</Dialog.Description>)}
              {deleting && <Dialog.Description>
                Delete <strong>{name}</strong>?
                {kind === 'project' && chatCount > 0 && ` Its chats will move to ${destinations[0]?.name ?? 'a new Workspace project'}.`}
                {kind === 'chat' && ' This removes its conversation history.'}
              </Dialog.Description>}
              <form.Subscribe selector={(state) => state.canSubmit && (!hasName || !!state.values.name.trim())
                && (!moving || destinations.some((project) => project.id === state.values.projectId))}>
                {(canSubmit) => (
                  <div className="dialog-actions">
                    <Dialog.CloseTrigger disabled={pending}>Cancel</Dialog.CloseTrigger>
                    <button type="submit" className={deleting ? 'file-delete-button' : undefined} disabled={pending || !canSubmit}>
                      {deleting ? 'Delete' : moving ? 'Move chat' : settings ? 'Save settings' : 'Rename'}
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
