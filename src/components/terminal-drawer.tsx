import { Dialog } from '@ark-ui/react/dialog'
import { Portal } from '@ark-ui/react/portal'
import { Terminal, useTerminal, type TerminalCore } from '@wterm/react'
import { IconChevronDown, IconFolder, IconTerminal2 } from '@tabler/icons-react'
import { useEffect, useRef, useState } from 'react'
import { readTerminalStart, type TerminalCommand } from '../contracts/terminal'

function terminalRequest(body: TerminalCommand, signal: AbortSignal) {
  return fetch('/api/terminal', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal,
  })
}

export function TerminalDrawer({ open, segments, onOpenChange }: {
  open: boolean
  segments: string[]
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog.Root lazyMount unmountOnExit open={open} onOpenChange={({ open }) => onOpenChange(open)}>
      <Dialog.Trigger className="terminal-trigger"><IconTerminal2 size={16} /> Terminal</Dialog.Trigger>
      <Portal>
        <Dialog.Backdrop className="scrim" />
        <Dialog.Positioner className="drawer-position">
          <Dialog.Content className="drawer">
            <Shell key={JSON.stringify(segments)} segments={segments} />
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  )
}

function Shell({ segments }: { segments: string[] }) {
  const { ref, write, focus } = useTerminal()
  const [core, setCore] = useState<TerminalCore>()
  const [cwd, setCwd] = useState('')
  const [status, setStatus] = useState('Connecting…')
  const connection = useRef<AbortController | null>(null)
  const session = useRef('')
  const queue = useRef(Promise.resolve())
  const size = useRef({ cols: 80, rows: 24 })

  useEffect(() => {
    let disposed = false
    import('@wterm/ghostty').then(({ GhosttyCore }) => GhosttyCore.load()).then((loaded) => {
      if (disposed) loaded.dispose()
      else setCore(loaded)
    }).catch(() => {
      if (!disposed) setStatus('Could not load the terminal emulator.')
    })
    return () => {
      disposed = true
      connection.current?.abort()
    }
  }, [])

  function send(action: Omit<Extract<TerminalCommand, { action: 'write' }>, 'id'>
    | Omit<Extract<TerminalCommand, { action: 'resize' }>, 'id'>) {
    const id = session.current
    const signal = connection.current?.signal
    if (!id || !signal || signal.aborted) return
    queue.current = queue.current.then(async () => {
      const response = await terminalRequest({ ...action, id }, signal)
      if (!response.ok && response.status !== 404) throw new Error(await response.text())
    }).catch(() => {
      if (!signal.aborted && session.current === id) setStatus('Terminal request failed.')
    })
  }

  async function connect(cols: number, rows: number) {
    connection.current?.abort()
    const controller = new AbortController()
    connection.current = controller
    const { signal } = controller
    try {
      const response = await terminalRequest({ action: 'start', cols, rows, segments }, signal)
      if (!response.ok || !response.body) throw new Error(await response.text())
      let metadata
      try {
        metadata = readTerminalStart(response.headers)
      } catch (error) {
        void response.body.cancel().catch(() => {})
        throw error
      }
      session.current = metadata.id
      setCwd(metadata.cwd)
      setStatus('')
      send({ action: 'resize', ...size.current })
      const reader = response.body.getReader()
      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          write(value)
        }
      } finally {
        await reader.cancel().catch(() => {})
        reader.releaseLock()
      }
      if (!signal.aborted) setStatus('Shell exited. Reopen Terminal to start a new session.')
    } catch (error) {
      if (!signal.aborted) setStatus(error instanceof Error ? error.message : 'Terminal connection failed.')
    } finally {
      if (connection.current === controller) session.current = ''
    }
  }

  return (
    <>
      <header className="drawer-header">
        <Dialog.Title><IconTerminal2 size={17} /> Terminal</Dialog.Title>
        {cwd && <span className="cwd" title={cwd}><IconFolder size={14} />{cwd}</span>}
        <Dialog.CloseTrigger className="drawer-close" aria-label="Close terminal"><IconChevronDown size={20} /></Dialog.CloseTrigger>
      </header>
      {status && <div className="terminal-status" role="status">{status}</div>}
      <div className="terminal-body">
        {core && <Terminal ref={ref} core={core} theme="gruvbox-dark" autoResize aria-label="Local shell"
          onReady={(term) => {
            size.current = { cols: term.cols, rows: term.rows }
            void connect(term.cols, term.rows)
            focus()
          }}
          onData={(data) => send({ action: 'write', data })}
          onResize={(cols, rows) => {
            size.current = { cols, rows }
            send({ action: 'resize', cols, rows })
          }}
          onError={() => setStatus('Could not initialize the terminal.')}
          onWorkingDirectory={(uri) => {
            try {
              const directory = new URL(uri)
              if (directory.protocol === 'file:') setCwd(decodeURIComponent(directory.pathname))
            } catch { /* Ignore invalid directory reports. */ }
          }}
        />}
      </div>
    </>
  )
}
