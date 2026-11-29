import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { createTreeCollection } from '@ark-ui/react/collection'
import { Drawer } from '@ark-ui/react/drawer'
import { Menu } from '@ark-ui/react/menu'
import { Portal } from '@ark-ui/react/portal'
import { TreeView } from '@ark-ui/react/tree-view'
import {
  IconChevronRight, IconFile, IconFileCode, IconFolder, IconFolderOpen, IconLink,
  IconPencil, IconTerminal2, IconTrash, IconX,
} from '@tabler/icons-react'
import { lazy, Suspense, useEffect, useState, type KeyboardEvent } from 'react'

import type { DirectoryEntry } from '../contracts/files'
import { directoryQueryOptions, fileActionMutationOptions } from '../workspace.queries'
import { FileActionDialog } from './file-action-dialog'

const FileEditor = lazy(() => import('./file-editor'))

type FileSelection = { kind: 'file' | 'directory'; name: string; segments: string[] }
type FileNode = DirectoryEntry & {
  id: string
  segments: string[]
  childrenCount?: number
  children?: FileNode[]
}

function includesPath(parent: string[], child: string[]) {
  return parent.length <= child.length && parent.every((segment, index) => segment === child[index])
}

function openKeyboardMenu(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
  event.preventDefault()
  event.stopPropagation()
  const row = event.currentTarget
  const { left, bottom } = row.getBoundingClientRect()
  row.dispatchEvent(new MouseEvent('contextmenu', {
    bubbles: true, cancelable: true, clientX: left + 20, clientY: bottom,
  }))
}

async function readDirectory(queryClient: QueryClient, segments: string[]) {
  const { name, entries } = await queryClient.fetchQuery(directoryQueryOptions(segments))
  const children = entries.map((entry): FileNode => {
    const path = [...segments, entry.name]
    return { ...entry, id: JSON.stringify(path), segments: path, childrenCount: entry.kind === 'directory' ? 1 : undefined }
  })
  return { name, children }
}

export function FilesDrawer({ onOpenTerminal, onProtectedChange }: {
  onOpenTerminal: (segments: string[]) => void
  onProtectedChange: (protectedFile: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  const [editorFile, setEditorFile] = useState<FileNode>()
  const [nextEntry, setNextEntry] = useState<FileNode>()
  const [protectedFile, setProtectedFile] = useState(false)
  const [switchBlocked, setSwitchBlocked] = useState(false)

  function openFile(node: FileNode) {
    if (node.id !== editorFile?.id) {
      setSwitchBlocked(protectedFile)
      if (!protectedFile) setNextEntry(node)
    }
    setOpen(false)
  }

  return (
    <>
      <Drawer.Root swipeDirection="end" lazyMount unmountOnExit open={open}
        onOpenChange={({ open }) => setOpen(open)}
        onExitComplete={() => {
          if (!nextEntry) return
          if (nextEntry.kind === 'directory') onOpenTerminal(nextEntry.segments)
          else setEditorFile(nextEntry)
          setNextEntry(undefined)
        }}
      >
        <Drawer.Trigger className="terminal-trigger"><IconFolder size={16} /> Files</Drawer.Trigger>
        <Portal>
          <Drawer.Backdrop className="scrim" />
          <Drawer.Positioner className="files-position">
            <Drawer.Content className="files-drawer">
              <header className="files-header">
                <Drawer.Title><IconFolderOpen size={18} /> Files</Drawer.Title>
                <Drawer.CloseTrigger className="icon-button files-close" aria-label="Close files"><IconX size={19} /></Drawer.CloseTrigger>
              </header>
              <FileTree onOpenFile={openFile} protectedPath={protectedFile ? editorFile?.segments : undefined}
                onOpenFolder={(node) => { setNextEntry(node); setOpen(false) }}
                onFileChanged={(node, replacement) => {
                  if (!editorFile || !includesPath(node.segments, editorFile.segments)) return
                  if (!replacement) setEditorFile(undefined)
                  else {
                    const segments = [...replacement.segments, ...editorFile.segments.slice(node.segments.length)]
                    setEditorFile({ ...editorFile, name: segments[segments.length - 1], segments, id: JSON.stringify(segments) })
                  }
                }} />
            </Drawer.Content>
          </Drawer.Positioner>
        </Portal>
      </Drawer.Root>
      {editorFile && (
        <Suspense fallback={null}>
          <FileEditor key={editorFile.id} segments={editorFile.segments} switchBlocked={switchBlocked}
            onClose={() => { setEditorFile(undefined); setSwitchBlocked(false) }}
            onProtectedChange={(value) => {
              setProtectedFile(value)
              onProtectedChange(value)
              if (!value) setSwitchBlocked(false)
            }}
          />
        </Suspense>
      )}
    </>
  )
}

function FileTree({ onOpenFile, onOpenFolder, onFileChanged, protectedPath }: {
  onOpenFile: (node: FileNode) => void
  onOpenFolder: (node: FileNode) => void
  onFileChanged: (node: FileSelection, replacement?: FileNode) => void
  protectedPath?: string[]
}) {
  const queryClient = useQueryClient()
  const fileAction = useMutation(fileActionMutationOptions(queryClient))
  const [collection, setCollection] = useState<ReturnType<typeof createTreeCollection<FileNode>>>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [targetId, setTargetId] = useState<string | null>(null)
  const [dialog, setDialog] = useState<{ action: 'rename' | 'delete'; file: FileSelection }>()

  useEffect(() => {
    const controller = new AbortController()
    void readDirectory(queryClient, []).then(({ name, children }) => {
      if (controller.signal.aborted) return
      setCollection(createTreeCollection<FileNode>({
        rootNode: { name, kind: 'directory', id: '[]', segments: [], children },
        nodeToValue: (node) => node.id,
        nodeToString: (node) => node.name,
      }))
    }).catch(() => {
      if (!controller.signal.aborted) setError('Could not load the working directory.')
    })
    return () => controller.abort()
  }, [attempt, queryClient])

  if (!collection) {
    return (
      <div className="files-body">
        {error ? <div className="files-status" role="alert">{error} <button type="button" onClick={() => {
          setError('')
          setAttempt((value) => value + 1)
        }}>Retry</button></div> : <p className="files-status" role="status">Loading files…</p>}
      </div>
    )
  }

  const target = targetId ? collection.findNode(targetId) : undefined
  const folderSelected = target?.kind === 'directory'

  function selectAction(action: string) {
    if (!target || target.kind === 'link') return
    setError('')
    if (action === 'open') {
      if (target.kind === 'directory') onOpenFolder(target)
      else onOpenFile(target)
    } else if (action === 'reveal') {
      void fileAction.mutateAsync({ action: 'reveal', segments: target.segments, kind: target.kind }).catch((failure: Error) => setError(failure.message))
    } else if (action === 'rename' || action === 'delete') {
      if (protectedPath && includesPath(target.segments, protectedPath)) {
        setError(`Save or discard edits in the editor before renaming or deleting this ${folderSelected ? 'folder' : 'file'}.`)
      } else {
        setDialog({ action, file: { ...target, kind: target.kind } })
      }
    }
  }

  function applyFileChange(node: FileSelection, name?: string) {
    const id = JSON.stringify(node.segments)
    const segments = name === undefined ? undefined : [...node.segments.slice(0, -1), name]
    const replacement = segments && name !== undefined ? {
      name, kind: node.kind, segments, id: JSON.stringify(segments),
      childrenCount: node.kind === 'directory' ? 1 : undefined,
    } : undefined
    setCollection((current) => {
      const indexPath = current?.getIndexPath(id)
      if (!current || !indexPath?.length) return current
      const parentPath = indexPath.slice(0, -1)
      const parent = parentPath.length ? current.at(parentPath) : current.rootNode
      if (!parent?.children) return current
      const remaining = parent.children.filter((child) => child.id !== id)
      if (replacement) remaining.push(replacement)
      remaining.sort((a, b) => Number(b.kind === 'directory') - Number(a.kind === 'directory') || a.name.localeCompare(b.name))
      const updated = { ...parent, children: remaining }
      return parentPath.length ? current.replace(parentPath, updated) : current.copy(updated)
    })
    onFileChanged(node, replacement)
    setDialog(undefined)
  }

  const { name, children } = collection.rootNode
  return (
    <div className="files-body">
      <TreeView.Root collection={collection} lazyMount
        loadChildren={async ({ node }) => {
          setError('')
          return (await readDirectory(queryClient, node.segments)).children
        }}
        onLoadChildrenComplete={({ collection }) => setCollection(collection)}
        onLoadChildrenError={({ nodes }) => setError(`Could not open ${nodes.map(({ node }) => node.name).join(', ')}.`)}
      >
        <TreeView.Label className="files-root-label">{name}</TreeView.Label>
        {error && <p className="files-status" role="alert">{error}</p>}
        {children?.length ? (
          <Menu.Root lazyMount unmountOnExit positioning={{ strategy: 'fixed' }}
            onTriggerValueChange={({ value }) => setTargetId(value)}
            onSelect={({ value }) => selectAction(value)}
          >
            <TreeView.Tree>{children.map((node, index) => <FileTreeNode key={node.id} node={node} indexPath={[index]} onOpenFile={onOpenFile} />)}</TreeView.Tree>
            <Menu.Positioner className="file-menu-position">
              <Menu.Content className="file-menu" aria-label="File actions">
                <Menu.Item value="open">
                  {folderSelected ? <><IconTerminal2 size={15} />Open in Terminal</> : <><IconFileCode size={15} />Open in editor</>}
                </Menu.Item>
                <Menu.Item value="reveal"><IconFolderOpen size={15} />Open in File Explorer</Menu.Item>
                <Menu.Item value="rename"><IconPencil size={15} />Rename</Menu.Item>
                <Menu.Separator />
                <Menu.Item value="delete" className="file-menu-delete"><IconTrash size={15} />Delete</Menu.Item>
              </Menu.Content>
            </Menu.Positioner>
          </Menu.Root>
        ) : <p className="files-status">This folder is empty.</p>}
      </TreeView.Root>
      {dialog && <FileActionDialog action={dialog.action} file={dialog.file} onCancel={() => setDialog(undefined)}
        onSuccess={(name) => applyFileChange(dialog.file, name)} />}
    </div>
  )
}

function FileTreeNode({ node, indexPath, onOpenFile }: { node: FileNode; indexPath: number[]; onOpenFile: (node: FileNode) => void }) {
  return (
    <TreeView.NodeProvider node={node} indexPath={indexPath}>
      {node.kind === 'directory' ? (
        <TreeView.Branch>
          <Menu.ContextTrigger asChild value={node.id}>
            <div role="presentation">
              <TreeView.BranchControl className="file-row file-folder" title={node.name} onKeyDown={openKeyboardMenu}>
                <TreeView.BranchIndicator className="file-chevron"><IconChevronRight size={14} /></TreeView.BranchIndicator>
                <IconFolder size={16} aria-hidden="true" />
                <TreeView.BranchText>{node.name}</TreeView.BranchText>
              </TreeView.BranchControl>
            </div>
          </Menu.ContextTrigger>
          <TreeView.BranchContent className="file-children">
            {node.children?.map((child, index) => <FileTreeNode key={child.id} node={child} indexPath={[...indexPath, index]} onOpenFile={onOpenFile} />)}
            {node.children?.length === 0 && <p className="files-status">Empty folder</p>}
          </TreeView.BranchContent>
        </TreeView.Branch>
      ) : node.kind === 'link' ? (
        <TreeView.Item className="file-row file-leaf" title={node.name}>
          <IconLink size={15} aria-hidden="true" />
          <TreeView.ItemText>{node.name}</TreeView.ItemText>
        </TreeView.Item>
      ) : (
        <Menu.ContextTrigger asChild value={node.id}>
          <div role="presentation">
            <TreeView.Item className="file-row file-leaf" title={node.name}
              onDoubleClick={() => onOpenFile(node)}
              onKeyDown={(event) => {
                openKeyboardMenu(event)
                if (event.key === 'Enter') {
                  event.preventDefault()
                  event.stopPropagation()
                  onOpenFile(node)
                }
              }}
            >
              <IconFile size={15} aria-hidden="true" />
              <TreeView.ItemText>{node.name}</TreeView.ItemText>
            </TreeView.Item>
          </div>
        </Menu.ContextTrigger>
      )}
    </TreeView.NodeProvider>
  )
}
