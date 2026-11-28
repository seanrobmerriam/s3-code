import { describe, expect, it } from 'vitest'
import { chatRequestSchema } from './chat'
import { fileCommandSchema, fileVersionSchema } from './files'
import { terminalCommandSchema } from './terminal'
import { readWorkspaceSnapshot } from './workspace'

describe('workspace storage', () => {
  const legacy = {
    projects: [{ id: 'workspace', name: 's3-code' }],
    projectId: 'workspace',
    chatId: '',
    chats: [{ id: 'old-chat', project: 'workspace', title: 'Old chat', messages: [
      { role: 'user', content: 'Hello' },
      { role: 'assistant', content: '' },
    ] }],
  }

  it('preserves legacy IDs, optional providers, and message order', () => {
    expect(readWorkspaceSnapshot(JSON.stringify(legacy))).toEqual(legacy)
  })

  it('rejects malformed JSON, invalid shape, and missing project references', () => {
    expect(() => readWorkspaceSnapshot('{')).toThrow()
    expect(() => readWorkspaceSnapshot('{"projects":[]}')).toThrow()
    expect(() => readWorkspaceSnapshot(JSON.stringify({
      ...legacy,
      chats: [{ ...legacy.chats[0], project: 'missing' }],
    }))).toThrow()
  })
})

describe('server contracts', () => {
  it('rejects unsupported chat providers and invalid conversations', () => {
    const messages = [{ role: 'user', content: 'Hello' }]
    expect(chatRequestSchema.safeParse({ provider: 'endpoint', messages }).success).toBe(true)
    expect(chatRequestSchema.safeParse({ provider: 'other', messages }).success).toBe(false)
    expect(chatRequestSchema.safeParse({ provider: 'codex', messages: [{ role: 'assistant', content: 'Hi' }] }).success).toBe(false)
    expect(chatRequestSchema.safeParse({ provider: 'codex', messages: [] }).success).toBe(false)
  })

  it('preserves file versions and rejects invalid file commands', () => {
    const version = 'ab'.repeat(32)
    expect(fileVersionSchema.parse(version)).toBe(version)
    expect(fileCommandSchema.safeParse({ action: 'read', segments: ['..', 'file'] }).success).toBe(false)
    expect(fileCommandSchema.safeParse({ action: 'read', segments: [] }).success).toBe(false)
    expect(fileCommandSchema.safeParse({ action: 'save', segments: ['file'], text: 'new', version: 'old' }).success).toBe(false)
    expect(fileCommandSchema.safeParse({ action: 'rename', segments: ['file'], name: ' ' }).success).toBe(false)
  })

  it('checks the terminal command shape and limits', () => {
    expect(terminalCommandSchema.parse({ action: 'start', cols: 80, rows: 24 })).toEqual({
      action: 'start', cols: 80, rows: 24, segments: [],
    })
    expect(terminalCommandSchema.safeParse({ action: 'resize', id: 'session', cols: 501, rows: 24 }).success).toBe(false)
    expect(terminalCommandSchema.safeParse({ action: 'write', id: 'session', data: 'x'.repeat(65537) }).success).toBe(false)
  })
})
