import { FloatingPanel } from '@ark-ui/react/floating-panel'
import { Portal } from '@ark-ui/react/portal'
import { languages } from '@codemirror/language-data'
import { gruvboxDark } from '@uiw/codemirror-theme-gruvbox-dark'
import CodeMirror, { EditorView, type Extension } from '@uiw/react-codemirror'
import { FileCode2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { fileSaveResultSchema, fileSnapshotSchema, type FileCommand } from './contracts/files'

const editorLabel = EditorView.contentAttributes.of({ 'aria-label': 'File contents' })
const basicSetup = { foldGutter: true, highlightActiveLine: true }

async function fileRequest(body: Extract<FileCommand, { action: 'read' | 'save' }>, signal?: AbortSignal) {
  const response = await fetch('/api/file', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  if (!response.ok) throw new Error(await response.text())
  const result: unknown = await response.json()
  return result
}

type EditorProps = {
  segments: string[]
  switchBlocked: boolean
  onClose: () => void
  onProtectedChange: (protectedFile: boolean) => void
}

export default function FileEditor({ segments, switchBlocked, onClose, onProtectedChange }: EditorProps) {
  const name = segments[segments.length - 1]
  const [snapshot, setSnapshot] = useState<{ text: string; version: string; newline: string }>()
  const [draft, setDraft] = useState('')
  const [extensions, setExtensions] = useState<Extension[]>([editorLabel])
  const [savedMessage, setSavedMessage] = useState('')
  const [error, setError] = useState('')
  const [closeBlocked, setCloseBlocked] = useState(false)
  const [saving, setSaving] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [editorRevision, setEditorRevision] = useState(0)
  const width = Math.min(780, window.innerWidth - 16)
  const height = Math.min(560, window.innerHeight - 24)
  const dirty = !!snapshot && draft !== snapshot.text

  useEffect(() => {
    const controller = new AbortController()
    fileRequest({ action: 'read', segments }, controller.signal).then((result) => fileSnapshotSchema.parse(result))
      .then(({ text, version }) => {
        if (controller.signal.aborted) return
        const newline = text.match(/\r\n|\n|\r/)?.[0] ?? '\n'
        const normalized = text.replace(/\r\n?/g, '\n')
        setSnapshot({ text: normalized, version, newline })
        setDraft(normalized)
      }).catch((failure: Error) => {
        if (!controller.signal.aborted) setError(failure.message)
      })
    return () => controller.abort()
  }, [segments, attempt])

  useEffect(() => {
    let active = true
    const language = languages.find((entry) => entry.filename?.test(name))
      ?? languages.find((entry) => entry.extensions.some((ext) => name.toLowerCase().endsWith(`.${ext}`)))
    void language?.load().then(({ extension }) => {
      if (active) setExtensions([editorLabel, extension])
    }).catch(() => {})
    return () => { active = false }
  }, [name])

  async function save() {
    if (!dirty || !snapshot || saving) return
    setSaving(true)
    setError('')
    setSavedMessage('')
    try {
      const text = snapshot.newline === '\n' ? draft : draft.replace(/\n/g, snapshot.newline)
      const { version } = fileSaveResultSchema.parse(await fileRequest({ action: 'save', segments, text, version: snapshot.version }))
      setSnapshot({ ...snapshot, text: draft, version })
      setSavedMessage('Saved')
      setCloseBlocked(false)
      onProtectedChange(false)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save this file.')
    } finally {
      setSaving(false)
    }
  }

  function discard() {
    if (!snapshot || saving) return
    setDraft(snapshot.text)
    setEditorRevision((value) => value + 1)
    setError('')
    setSavedMessage('Changes discarded')
    setCloseBlocked(false)
    onProtectedChange(false)
  }

  function requestClose() {
    if (saving) return
    if (dirty) setCloseBlocked(true)
    else onClose()
  }

  return (
    <FloatingPanel.Root open strategy="fixed" closeOnEscape allowOverflow={false}
      defaultSize={{ width, height }}
      minSize={{ width: Math.min(320, width), height: Math.min(230, height) }}
      maxSize={{ width: window.innerWidth, height: window.innerHeight }}
      defaultPosition={{ x: (window.innerWidth - width) / 2, y: (window.innerHeight - height) / 2 }}
      onOpenChange={({ open }) => { if (!open) requestClose() }}
    >
      <Portal>
        <FloatingPanel.Positioner className="file-editor-position">
          <FloatingPanel.Content className="file-editor-panel">
            <FloatingPanel.Header className="file-editor-header">
              <FloatingPanel.DragTrigger className="file-editor-drag">
                <FileCode2 size={17} aria-hidden="true" />
                <FloatingPanel.Title title={segments.join('/')}>{name}</FloatingPanel.Title>
              </FloatingPanel.DragTrigger>
              <FloatingPanel.Control>
                <button type="button" className="icon-button editor-close" disabled={saving} onClick={requestClose} aria-label="Close editor"><X size={18} /></button>
              </FloatingPanel.Control>
            </FloatingPanel.Header>
            <FloatingPanel.Body className="file-editor-body">
              {snapshot ? (
                <CodeMirror key={editorRevision} className="file-editor-code" value={draft} extensions={extensions}
                  basicSetup={basicSetup} theme={gruvboxDark} height="100%" readOnly={saving} indentWithTab={false}
                  onChange={(value) => {
                    setDraft(value)
                    setSavedMessage('')
                    setError('')
                    onProtectedChange(value !== snapshot.text)
                  }}
                />
              ) : error ? (
                <div className="file-editor-load" role="alert">{error}
                  <button className="editor-button" type="button" onClick={() => {
                    setError('')
                    setAttempt((value) => value + 1)
                  }}>Retry</button>
                </div>
              ) : <p className="file-editor-load" role="status">Loading file…</p>}
            </FloatingPanel.Body>
            <footer className="file-editor-footer">
              <span className={snapshot && error ? 'error' : ''} role={snapshot && error ? 'alert' : 'status'}>
                {snapshot && error ? error
                  : dirty && (closeBlocked || switchBlocked) ? 'Save or discard edits before closing or opening another file.'
                  : dirty ? 'Unsaved changes' : savedMessage}
              </span>
              <div className="file-editor-actions">
                <button className="editor-button" type="button" disabled={!dirty || saving} onClick={discard}>Discard</button>
                <button className="editor-button editor-save" type="button" disabled={!dirty || saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save'}</button>
              </div>
            </footer>
            <FloatingPanel.ResizeTrigger className="file-editor-resize" axis="se" />
          </FloatingPanel.Content>
        </FloatingPanel.Positioner>
      </Portal>
    </FloatingPanel.Root>
  )
}
