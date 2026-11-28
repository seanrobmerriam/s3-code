import { Dialog } from '@ark-ui/react/dialog'
import { Portal } from '@ark-ui/react/portal'
import { createFileRoute } from '@tanstack/react-router'
import {
  ArrowRight, ArrowUp, Braces, ChevronDown, ChevronRight, Code2, FileSearch, Folder,
  GitBranch, Menu, MessageSquare, Plus, Square, X,
} from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import Markdown from 'react-markdown'
import { streamReply } from '../chat-client'
import type { Provider } from '../contracts/chat'
import { resolveWorkspaceSelection, workspaceSearchSchema, type Chat } from '../contracts/workspace'
import { CodexAccount } from '../codex-account'
import { FilesDrawer } from '../files-drawer'
import { SidebarActionDialog, SidebarMenus, SidebarRow, type SidebarSelection, type SidebarValues } from '../sidebar-actions'
import { TerminalDrawer } from '../terminal-drawer'
import { useWorkspace } from '../use-workspace'

export const Route = createFileRoute('/')({ validateSearch: workspaceSearchSchema, component: Workspace })

const suggestions = [
  { icon: FileSearch, title: 'Understand a codebase', text: 'Help me understand this codebase. I’ll share its structure and entry points.' },
  { icon: Braces, title: 'Write a function', text: 'Help me write a function. I’ll describe its inputs and expected output.' },
  { icon: GitBranch, title: 'Review a change', text: 'Help me review a change. I’ll paste the diff and explain the intended behavior.' },
]

function Workspace() {
  const { data, ready, failed, writeFailed, retry, update } = useWorkspace()
  const [terminalOpen, setTerminalOpen] = useState(false)
  const [terminalSegments, setTerminalSegments] = useState<string[]>([])
  const [sidebar, setSidebar] = useState(false)
  const [projectsExpanded, setProjectsExpanded] = useState(true)
  const [draft, setDraft] = useState('')
  const [running, setRunning] = useState('')
  const [error, setError] = useState<{ id: string; text: string }>()
  const [sidebarAction, setSidebarAction] = useState<SidebarSelection>()
  const [reply, setReply] = useState('')
  const request = useRef<AbortController | null>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const selection = resolveWorkspaceSelection(data, search)
  const project = data.projects.find(({ id }) => id === selection.project) ?? data.projects[0]
  const chat = data.chats.find(({ id }) => id === selection.chat)
  const provider = (chat ? chat.provider : project.provider ?? data.provider) ?? 'endpoint'
  const actionProject = sidebarAction?.kind === 'project' ? data.projects.find((item) => item.id === sidebarAction.id) : undefined
  const actionChat = sidebarAction?.kind === 'chat' ? data.chats.find((item) => item.id === sidebarAction.id) : undefined

  useEffect(() => () => request.current?.abort(), [])

  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [chat, reply])

  useEffect(() => {
    if (!ready || search.project !== undefined || search.chat !== undefined) return
    void navigate({ search: { project: selection.project, chat: selection.chat }, replace: true })
  }, [ready, search.project, search.chat, selection.project, selection.chat, navigate])

  function resetComposer() {
    setDraft('')
    setSidebar(false)
  }

  function select(projectId: string, chatId?: string) {
    resetComposer()
    return navigate({ search: { project: projectId, chat: chatId } })
  }

  async function addProject(name: string) {
    const id = crypto.randomUUID()
    const saved = await update((value) => ({
      ...value, projects: [...value.projects, { id, name }],
    }))
    if (!saved) return false
    setProjectsExpanded(true)
    await select(id)
    return true
  }

  async function applySidebarAction(selection: SidebarSelection, fields: SidebarValues) {
    const { action, id, kind } = selection
    const saved = await update((value) => {
      if (action === 'delete' && kind === 'chat') {
        return {
          ...value, chats: value.chats.filter((item) => item.id !== id),
          chatId: value.chatId === id ? '' : value.chatId,
        }
      }
      if (action === 'delete' && kind === 'project') {
        const remaining = value.projects.filter((item) => item.id !== id)
        const destination = remaining[0] ?? { id: crypto.randomUUID(), name: 'Workspace' }
        return {
          ...value, projects: remaining.length ? remaining : [destination],
          chats: value.chats.map((item) => item.project === id ? { ...item, project: destination.id } : item),
          projectId: value.projectId === id ? destination.id : value.projectId,
        }
      }
      if (action === 'move' && kind === 'chat') {
        if (!value.projects.some((item) => item.id === fields.projectId)) throw new Error('The destination no longer exists.')
        return {
          ...value, chats: value.chats.map((item) => item.id === id ? { ...item, project: fields.projectId } : item),
          projectId: value.chatId === id ? fields.projectId : value.projectId,
        }
      }
      if (kind === 'project') {
        return {
          ...value, projects: value.projects.map((item) => item.id === id
            ? { ...item, name: fields.name, provider: action === 'settings' ? fields.provider : item.provider } : item),
        }
      }
      return { ...value, chats: value.chats.map((item) => item.id === id ? { ...item, title: fields.name } : item) }
    })
    if (!saved) return
    if (action === 'delete' && kind === 'chat') {
      if (running === id) request.current?.abort()
      if (chat?.id === id) setDraft('')
    }
    if (action === 'move' && chat?.id === id) {
      await navigate({ search: { project: fields.projectId, chat: id }, replace: true })
    } else if (action === 'delete' && (kind === 'project' ? project.id === id : chat?.id === id)) {
      const destination = kind === 'project' ? saved.projects[0].id : project.id
      const movedChat = kind === 'project' ? saved.chats.find((item) => item.id === chat?.id) : undefined
      await navigate({ search: { project: movedChat?.project ?? destination, chat: movedChat?.id }, replace: true })
    }
    setSidebarAction(undefined)
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    const content = draft.trim()
    if (!content || request.current || !ready) return
    const id = chat?.id ?? crypto.randomUUID()
    const controller = new AbortController()
    request.current = controller
    setRunning(id)
    setError(undefined)
    let partial = ''
    try {
      const saved = await update((value) => {
        const current = value.chats.find((item) => item.id === id)
        if (chat && !current) throw new Error('The chat no longer exists.')
        const nextChat: Chat = {
          id, project: current?.project ?? project.id, provider,
          title: current?.title ?? content.replace(/\s+/g, ' ').slice(0, 54),
          messages: [...(current?.messages ?? []), { role: 'user', content }],
        }
        return { ...value, chats: [nextChat, ...value.chats.filter((item) => item.id !== id)] }
      })
      const sent = saved?.chats.find((item) => item.id === id)
      if (!sent) return
      if (!chat) void navigate({ search: { project: sent.project, chat: sent.id } })
      setDraft((current) => current === draft ? '' : current)
      try {
        await streamReply(sent.messages, provider, (text) => {
          partial = text
          setReply(text)
        }, controller.signal)
      } catch (failure) {
        if (!controller.signal.aborted) {
          setError({ id, text: failure instanceof Error ? failure.message : 'The reply failed.' })
        }
      }
      if (partial) {
        const completed = await update((value) => ({
          ...value, chats: value.chats.map((item) => {
            if (item.id !== id) return item
            if (JSON.stringify(item.messages) !== JSON.stringify(sent.messages)) throw new Error('The conversation changed in another tab.')
            return { ...item, messages: [...item.messages, { role: 'assistant', content: partial }] }
          }),
        }))
        if (!completed) setError({ id, text: 'The reply could not be saved.' })
      }
    } finally {
      request.current = null
      setRunning('')
      setReply('')
    }
  }

  function onComposerKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      event.currentTarget.form?.requestSubmit()
    }
  }

  return (
    <div className="app">
      {sidebar && <button className="mobile-scrim" aria-label="Close sidebar" onClick={() => setSidebar(false)} />}
      <aside className={sidebar ? 'sidebar sidebar-open' : 'sidebar'} aria-label="Workspace sidebar">
        <div className="brand"><span className="brand-icon"><Code2 size={20} /></span><span>S3 Code</span>
          <button className="mobile-close icon-button" aria-label="Close sidebar" onClick={() => setSidebar(false)}><X size={19} /></button>
        </div>
        <button className="new-chat" onClick={() => { void select(project.id); if (!sidebar) composer.current?.focus() }}>
          <Plus size={17} /> New chat
        </button>
        <SidebarMenus onAction={setSidebarAction}>
          <div className="sidebar-scroll">
            <div className="section-heading">
              <button className="section-toggle" aria-expanded={projectsExpanded} onClick={() => setProjectsExpanded(!projectsExpanded)}>
                {projectsExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />} Projects
              </button>
              <ProjectDialog onAdd={addProject} disabled={!ready} />
            </div>
            {projectsExpanded && <nav aria-label="Projects">
              {data.projects.map((item) => (
                <SidebarRow kind="project" id={item.id} active={item.id === project.id} key={item.id} search={{ project: item.id }} onSelect={resetComposer}>
                  <Folder size={16} /> <span>{item.name}</span>
                </SidebarRow>
              ))}
            </nav>}
            <div className="section-heading chats-heading">Chats</div>
            <nav aria-label="Chats">
              {data.chats.filter((item) => item.project === project.id).map((item) => (
                <SidebarRow kind="chat" id={item.id} active={item.id === chat?.id} key={item.id} search={{ project: item.project, chat: item.id }} onSelect={resetComposer}>
                  <MessageSquare size={15} /> <span>{item.title}</span>
                </SidebarRow>
              ))}
              {!data.chats.some((item) => item.project === project.id) && <p className="sidebar-empty">No chats yet</p>}
            </nav>
          </div>
        </SidebarMenus>
        <div className="sidebar-footer"><span className="local-dot" /> Local workspace</div>
      </aside>

      {sidebarAction && (actionProject || actionChat) && (
        <SidebarActionDialog selection={sidebarAction} name={actionProject?.name ?? actionChat?.title ?? ''}
          provider={actionProject?.provider} projectId={actionProject?.id ?? actionChat?.project}
          projects={data.projects} chatCount={data.chats.filter((item) => item.project === actionProject?.id).length}
          onCancel={() => setSidebarAction(undefined)} onSubmit={(fields) => applySidebarAction(sidebarAction, fields)} />
      )}

      <main className="main">
        <header className="topbar">
          <div className="breadcrumb">
            <button className="mobile-menu icon-button" aria-label="Open sidebar" onClick={() => setSidebar(true)}><Menu size={20} /></button>
            <Folder size={16} className="breadcrumb-folder" /><span>{project.name}</span>
            <ChevronRight size={14} /><strong>{chat?.title ?? 'New chat'}</strong>
          </div>
          <div className="topbar-actions">
            <FilesDrawer onOpenTerminal={(segments) => {
              setTerminalSegments(segments)
              setTerminalOpen(true)
            }} />
            <TerminalDrawer open={terminalOpen} segments={terminalSegments} onOpenChange={(open) => {
              if (open) setTerminalSegments([])
              setTerminalOpen(open)
            }} />
          </div>
        </header>
        <div className={chat ? 'chat-space has-messages' : 'chat-space'}>
          {chat ? (
            <div className="message-scroll" ref={log} aria-label="Conversation">
              <div className="messages">
                {chat.messages.map((message, index) => (
                  <article className={`message ${message.role}`} key={index} aria-label={message.role === 'user' ? 'You' : 'Assistant'}>
                    {message.role === 'assistant' && <span className="assistant-icon"><Code2 size={17} /></span>}
                    <div className="message-content">{message.role === 'assistant' ? <Markdown>{message.content}</Markdown> : message.content}</div>
                  </article>
                ))}
                {running === chat.id && chat.messages.at(-1)?.role === 'user' && (reply ? (
                  <article className="message assistant" aria-label="Assistant">
                    <span className="assistant-icon"><Code2 size={17} /></span>
                    <div className="message-content"><Markdown>{reply}</Markdown></div>
                  </article>
                ) : <p className="reply-state" role="status">Thinking…</p>)}
                {error?.id === chat.id && <p className="error" role="alert">{error.text}</p>}
              </div>
            </div>
          ) : (
            <section className="welcome">
              <div className="welcome-icon"><Code2 size={32} strokeWidth={1.75} /></div>
              <h1>What are we building?</h1>
              <p>Ask a question, share a snippet, or work through a change.</p>
            </section>
          )}
          <div className="compose-area">
            <form className="composer" onSubmit={submit}>
              <textarea ref={composer} aria-label="Message" placeholder="Message S3 Code…" rows={2} value={draft}
                onKeyDown={onComposerKey} onChange={(event) => setDraft(event.target.value)} />
              <div className="composer-footer">
                <div className="composer-controls">
                  {chat ? <span className="provider-label">{provider === 'codex' ? 'Codex' : 'Model endpoint'}</span> :
                    <select className="provider-select" aria-label="Chat provider" value={provider}
                      onChange={(event) => {
                        const selected = event.target.value as Provider
                        void update((value) => project.provider
                          ? { ...value, projects: value.projects.map((item) => item.id === project.id ? { ...item, provider: selected } : item) }
                          : { ...value, provider: selected })
                      }}>
                      <option value="endpoint">Model endpoint</option>
                      <option value="codex">Codex</option>
                    </select>}
                  {provider === 'codex' && <CodexAccount />}
                </div>
                {running === chat?.id && running ? (
                  <button className="send" type="button" aria-label="Stop reply" onClick={() => request.current?.abort()}><Square size={15} fill="currentColor" /></button>
                ) : (
                  <button className="send" type="submit" aria-label="Send message" disabled={!ready || !draft.trim() || !!running}><ArrowUp size={20} /></button>
                )}
              </div>
            </form>
            {failed && <p className="error" role="alert">Saved workspace could not be loaded. <button type="button" onClick={retry}>Retry</button></p>}
            {writeFailed && <p className="error" role="alert">The workspace change could not be saved.</p>}
            {!chat && <div className="suggestions" aria-label="Prompt suggestions">
              {suggestions.map(({ icon: Icon, title, text }) => (
                <button key={title} onClick={() => { setDraft(text); composer.current?.focus() }}>
                  <Icon size={17} /><span>{title}</span><ArrowRight size={14} className="suggestion-arrow" />
                </button>
              ))}
            </div>}
          </div>
        </div>
      </main>
    </div>
  )
}

function ProjectDialog({ onAdd, disabled }: { onAdd: (name: string) => Promise<boolean>; disabled: boolean }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [adding, setAdding] = useState(false)
  return (
    <Dialog.Root open={open} onOpenChange={({ open }) => { setOpen(open); if (!open) setName('') }}>
      <Dialog.Trigger className="icon-button add-project" aria-label="Add project" disabled={disabled}><Plus size={16} /></Dialog.Trigger>
      <Portal>
        <Dialog.Backdrop className="scrim" />
        <Dialog.Positioner className="project-position">
          <Dialog.Content className="project-dialog">
            <Dialog.Title>New project</Dialog.Title>
            <form onSubmit={async (event) => {
              event.preventDefault()
              if (!name.trim() || adding) return
              setAdding(true)
              if (await onAdd(name.trim())) {
                setName('')
                setOpen(false)
              }
              setAdding(false)
            }}>
              <label htmlFor="project-name">Project name</label>
              <input id="project-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={60} required />
              <div className="dialog-actions"><Dialog.CloseTrigger>Cancel</Dialog.CloseTrigger><button type="submit" disabled={adding || !name.trim()}>Create project</button></div>
            </form>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  )
}
