import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { expect, it } from 'vitest'
import { changeWorkspaceEntry, readWorkspaceFile, saveWorkspaceFile } from '../files.server'

it('saves with the current version and keeps external edits on conflict', async () => {
  const directory = await mkdtemp(join(process.cwd(), '.editor-test-'))
  const path = join(directory, 'notes.txt')
  const segments = [basename(directory), 'notes.txt']
  try {
    await writeFile(path, 'original\r\n')
    const first = await readWorkspaceFile(segments)
    expect(first.text).toBe('original\r\n')

    const saved = await saveWorkspaceFile({ segments, text: 'edited\r\n', version: first.version })
    expect(saved.version).not.toBe(first.version)
    expect(await readWorkspaceFile(segments)).toEqual({ text: 'edited\r\n', version: saved.version })

    await writeFile(path, 'external change')
    await expect(saveWorkspaceFile({ segments, text: 'local draft', version: saved.version }))
      .rejects.toMatchObject({ status: 409 })
    expect(await readFile(path, 'utf8')).toBe('external change')
  } finally {
    await rm(directory, { recursive: true })
  }
})

it('renames a file without replacing an existing destination', async () => {
  const directory = await mkdtemp(join(process.cwd(), '.rename-test-'))
  const source = join(directory, 'before.txt')
  const destination = join(directory, 'after.txt')
  const segments = [basename(directory), 'before.txt']
  try {
    await writeFile(source, 'source')
    await writeFile(destination, 'destination')
    const command = { action: 'rename', segments, name: 'after.txt' } as const
    await expect(changeWorkspaceEntry(command)).rejects.toMatchObject({ status: 409 })
    expect(await readFile(destination, 'utf8')).toBe('destination')
    await rm(destination)
    await changeWorkspaceEntry(command)
    expect(await readFile(destination, 'utf8')).toBe('source')
    await expect(readFile(source)).rejects.toMatchObject({ code: 'ENOENT' })
  } finally {
    await rm(directory, { recursive: true })
  }
})
