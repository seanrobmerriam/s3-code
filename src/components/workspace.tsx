import { useQuery } from '@tanstack/react-query'
import { Link, getRouteApi, useBlocker } from '@tanstack/react-router'
import { useCreateStore, useSelector } from '@tanstack/react-store'
import {
  IconArrowRight, IconArrowUp, IconBraces, IconChevronDown, IconChevronRight, IconCode,
  IconFileSearch, IconFolder, IconGitBranch, IconMenu2, IconMessage, IconPlus,
  IconSquareFilled, IconX,
} from '@tabler/icons-react'
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import Markdown from 'react-markdown'
import { streamReply } from '../chat-client'
import { defaultProvider, type Provider } from '../contracts/chat'
import { resolveWorkspaceSelection, workspaceNameSchema, type Chat } from '../contracts/workspace'
import { CodexAccount } from './codex-account'
import { FilesDrawer } from './files-drawer'
import { SidebarActionDialog, SidebarMenus, SidebarRow, type SidebarSelection, type SidebarValues } from './sidebar-actions'
import { TerminalDrawer } from './terminal-drawer'
import { workspaceCapabilitiesQuery } from '../workspace.queries'
import { useWorkspace } from '../use-workspace'

import { ProjectDialog } from './project-dialog'

const route = getRouteApi('/')

const suggestions = [
  { icon: IconFileSearch, title: 'Understand a codebase', text: 'Help me understand this codebase. I’ll share its structure and entry points.' },
  { icon: IconBraces, title: 'Write a function', text: 'Help me write a function. I’ll describe its inputs and expected output.' },
  { icon: IconGitBranch, title: 'Review a change', text: 'Help me review a change. I’ll paste the diff and explain the intended behavior.' },
]

export function Workspace() {
  const { data, ready, failed, writeFailed, retry, update } = useWorkspace()
  const ui = useCreateStore<{
    sidebar: boolean
    terminal: { open: boolean; segments: string[] }
    reply: { chatId: string; text: string } | null
  }>({ sidebar: false, terminal: { open: false, segments: [] }, reply: null })
  const sidebar = useSelector(ui, (state) => state.sidebar)
  const terminal = useSelector(ui, (state) => state.terminal)
  const running = useSelector(ui, (state) => state.reply?.chatId ?? '')
  const reply = useSelector(ui, (state) => state.reply?.text ?? '')
  const [projectsExpanded, setProjectsExpanded] = useState(true)
  const [draft, setDraft] = useState('')
  const [protectedFile, setProtectedFile] = useState(false)
  useBlocker({
    shouldBlockFn: ({ next }) => protectedFile && next.routeId !== '/'
      && !window.confirm('Leave the workspace and discard unsaved file edits?'),
    enableBeforeUnload: protectedFile,
  })
  const [error, setError] = useState<{ id: string; text: string }>()
  const [sidebarAction, setSidebarAction] = useState<SidebarSelection>()
  const request = useRef<AbortController | null>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const { data: capabilities } = useQuery(workspaceCapabilitiesQuery)
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const selection = resolveWorkspaceSelection(data, search)
  const project = data.projects.find(({ id }) => id === selection.project) ?? data.projects[0]
  const chat = data.chats.find(({ id }) => id === selection.chat)
  // Older conversations without a saved provider originally used the model endpoint.
  const provider = chat ? chat.provider ?? 'endpoint' : project.provider ?? data.provider ?? defaultProvider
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

  function setSidebar(open: boolean) {
    ui.setState((state) => ({ ...state, sidebar: open }))
  }

  function setTerminal(open: boolean, segments: string[] = []) {
    ui.setState((state) => ({ ...state, terminal: { open, segments } }))
  }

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
      ...value, projects: [...value.projects, { id, name: workspaceNameSchema.parse(name) }],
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
            ? { ...item, name: workspaceNameSchema.parse(fields.name), provider: action === 'settings' ? fields.provider : item.provider } : item),
        }
      }
      return { ...value, chats: value.chats.map((item) => item.id === id ? { ...item, title: workspaceNameSchema.parse(fields.name) } : item) }
    })
    if (!saved) return false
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
    return true
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    const content = draft.trim()
    if (!content || request.current || !ready) return
    const id = chat?.id ?? crypto.randomUUID()
    const controller = new AbortController()
    request.current = controller
    ui.setState((state) => ({ ...state, reply: { chatId: id, text: '' } }))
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
          ui.setState((state) => ({ ...state, reply: { chatId: id, text } }))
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
      ui.setState((state) => ({ ...state, reply: null }))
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
        <div className="brand"><span className="brand-icon"><IconCode size={20} /></span><span>S3 Code</span>
          <button className="mobile-close icon-button" aria-label="Close sidebar" onClick={() => setSidebar(false)}><IconX size={19} /></button>
        </div>
        <button className="new-chat" onClick={() => { void select(project.id); if (!sidebar) composer.current?.focus() }}>
          <IconPlus size={17} /> New chat
        </button>
        <SidebarMenus onAction={setSidebarAction}>
          <div className="sidebar-scroll">
            <div className="section-heading">
              <button className="section-toggle" aria-expanded={projectsExpanded} onClick={() => setProjectsExpanded(!projectsExpanded)}>
                {projectsExpanded ? <IconChevronDown size={13} /> : <IconChevronRight size={13} />} Projects
              </button>
              <ProjectDialog onAdd={addProject} disabled={!ready} />
            </div>
            {projectsExpanded && <nav aria-label="Projects">
              {data.projects.map((item) => (
                <SidebarRow kind="project" id={item.id} active={item.id === project.id} key={item.id} search={{ project: item.id }} onSelect={resetComposer}>
                  <IconFolder size={16} /> <span>{item.name}</span>
                </SidebarRow>
              ))}
            </nav>}
            <div className="section-heading chats-heading">Chats</div>
            <nav aria-label="Chats">
              {data.chats.filter((item) => item.project === project.id).map((item) => (
                <SidebarRow kind="chat" id={item.id} active={item.id === chat?.id} key={item.id} search={{ project: item.project, chat: item.id }} onSelect={resetComposer}>
                  <IconMessage size={15} /> <span>{item.title}</span>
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
            <button className="mobile-menu icon-button" aria-label="Open sidebar" onClick={() => setSidebar(true)}><IconMenu2 size={20} /></button>
            <IconFolder size={16} className="breadcrumb-folder" /><span>{project.name}</span>
            <IconChevronRight size={14} /><strong>{chat?.title ?? 'New chat'}</strong>
          </div>
          <div className="topbar-actions">
            {capabilities?.fileDetails && <Link className="terminal-trigger files-details-link" to="/files"
              search={{ project: project.id, chat: chat?.id }}>File details</Link>}
            <FilesDrawer onProtectedChange={setProtectedFile} onOpenTerminal={(segments) => setTerminal(true, segments)} />
            <TerminalDrawer open={terminal.open} segments={terminal.segments} onOpenChange={setTerminal} />
          </div>
        </header>
        <div className={chat ? 'chat-space has-messages' : 'chat-space'}>
          {chat ? (
            <div className="message-scroll" ref={log} aria-label="Conversation">
              <div className="messages">
                {chat.messages.map((message, index) => (
                  <article className={`message ${message.role}`} key={index} aria-label={message.role === 'user' ? 'You' : 'Assistant'}>
                    {message.role === 'assistant' && <span className="assistant-icon"><IconCode size={17} /></span>}
                    <div className="message-content">{message.role === 'assistant' ? <Markdown>{message.content}</Markdown> : message.content}</div>
                  </article>
                ))}
                {running === chat.id && chat.messages.at(-1)?.role === 'user' && (reply ? (
                  <article className="message assistant" aria-label="Assistant">
                    <span className="assistant-icon"><IconCode size={17} /></span>
                    <div className="message-content"><Markdown>{reply}</Markdown></div>
                  </article>
                ) : <p className="reply-state" role="status">Thinking…</p>)}
                {error?.id === chat.id && <p className="error" role="alert">{error.text}</p>}
              </div>
            </div>
          ) : (
            <section className="welcome">
              <div className="welcome-icon"><IconCode size={32} stroke={1.75} /></div>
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
                      {capabilities?.providers.map((option) => (
                        <option key={option} value={option}>{option === 'codex' ? 'Codex' : 'Model endpoint'}</option>
                      ))}
                    </select>}
                  {provider === 'codex' && <CodexAccount />}
                </div>
                {running === chat?.id && running ? (
                  <button className="send" type="button" aria-label="Stop reply" onClick={() => request.current?.abort()}><IconSquareFilled size={15} /></button>
                ) : (
                  <button className="send" type="submit" aria-label="Send message" disabled={!ready || !draft.trim() || !!running}><IconArrowUp size={20} /></button>
                )}
              </div>
            </form>
            {failed && <p className="error" role="alert">Saved workspace could not be loaded. <button type="button" onClick={retry}>Retry</button></p>}
            {writeFailed && <p className="error" role="alert">The workspace change could not be saved.</p>}
            {!chat && <div className="suggestions" aria-label="Prompt suggestions">
              {suggestions.map(({ icon: Icon, title, text }) => (
                <button key={title} onClick={() => { setDraft(text); composer.current?.focus() }}>
                  <Icon size={17} /><span>{title}</span><IconArrowRight size={14} className="suggestion-arrow" />
                </button>
              ))}
            </div>}
          </div>
        </div>
      </main>
    </div>
  )
}
