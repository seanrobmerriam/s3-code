import { execFile, spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { link, lstat, open, readdir, realpath, rename, unlink } from 'node:fs/promises'
import { basename, dirname, join, sep } from 'node:path'
import { promisify } from 'node:util'
import trash from 'trash'
import type { DirectoryEntry, FileAction, SaveFileRequest } from './contracts/files'
import { resolveEntry, validPlatformSegments, WorkspaceFileError } from './workspace.server'

const maxFileBytes = 2 * 1024 * 1024
const busyEntries = new Set<string>()
const runFile = promisify(execFile)

function lockEntry(path: string) {
  if ([...busyEntries].some((entry) => entry === path || entry.startsWith(path + sep) || path.startsWith(entry + sep))) {
    throw new WorkspaceFileError('Another change in this path is in progress. Try again.', 409)
  }
  busyEntries.add(path)
  return () => busyEntries.delete(path)
}

export async function listWorkspaceDirectory(segments: string[]) {
  if (!validPlatformSegments(segments)) throw new WorkspaceFileError('Invalid directory path.', 400)
  const { root, path } = await resolveEntry(segments, 'directory')
  const entries = (await readdir(path, { withFileTypes: true }))
    .map((entry): DirectoryEntry => ({
      name: entry.name,
      kind: entry.isDirectory() ? 'directory' : entry.isSymbolicLink() ? 'link' : 'file',
    }))
    .sort((a, b) => Number(b.kind === 'directory') - Number(a.kind === 'directory')
      || a.name.localeCompare(b.name) || (a.name < b.name ? -1 : Number(a.name > b.name)))
  return { name: basename(root) || root, entries }
}

function fileVersion(text: string | Uint8Array) {
  return createHash('sha256').update(text).digest('hex')
}

async function readTextFile(path: string) {
  const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    const stats = await handle.stat()
    if (!stats.isFile()) throw new WorkspaceFileError('Only regular files can be edited.', 404)
    if (stats.size > maxFileBytes) throw new WorkspaceFileError('This file exceeds the 2 MB editor limit.', 413)
    const data = Buffer.allocUnsafe(stats.size + 1)
    let offset = 0
    while (offset < data.length) {
      const { bytesRead } = await handle.read(data, offset, data.length - offset, offset)
      if (bytesRead === 0) break
      offset += bytesRead
    }
    if (offset !== stats.size) throw new WorkspaceFileError('The file changed while it was being read. Please reopen it.', 409)
    const bytes = data.subarray(0, offset)
    let text: string
    try {
      text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
      if (text.includes('\0')) throw new Error()
    } catch {
      throw new WorkspaceFileError('The editor supports UTF-8 text files.', 415)
    }
    return { text, version: fileVersion(bytes), mode: stats.mode & 0o777 }
  } finally {
    await handle.close()
  }
}

async function saveTextFile(segments: string[], path: string, text: string, version: string) {
  const release = lockEntry(path)
  const temporary = join(dirname(path), `.s3-editor-${randomUUID()}.tmp`)
  let temporaryCreated = false
  try {
    const current = await readTextFile(path)
    const conflict = new WorkspaceFileError('The file changed on disk. Copy your edits, then reopen the file before saving.', 409)
    if (current.version !== version) throw conflict
    const handle = await open(temporary, 'wx', 0o600)
    temporaryCreated = true
    try {
      await handle.writeFile(text, 'utf8')
      await handle.chmod(current.mode)
    } finally {
      await handle.close()
    }
    const latest = await resolveEntry(segments, 'file')
    if (latest.path !== path || (await readTextFile(path)).version !== version) throw conflict
    await rename(temporary, path)
    temporaryCreated = false
    return fileVersion(text)
  } finally {
    release()
    if (temporaryCreated) await unlink(temporary).catch(() => {})
  }
}

async function resolveWorkspaceFile(segments: string[]) {
  if (!validPlatformSegments(segments)) throw new WorkspaceFileError('Invalid file path.', 400)
  return (await resolveEntry(segments, 'file')).path
}

export async function readWorkspaceFile(segments: string[]) {
  const path = await resolveWorkspaceFile(segments)
  const { text, version } = await readTextFile(path)
  return { text, version }
}

export async function saveWorkspaceFile({ segments, text, version }: SaveFileRequest) {
  if (Buffer.byteLength(text, 'utf8') > maxFileBytes) {
    throw new WorkspaceFileError('This file exceeds the 2 MB editor limit.', 413)
  }
  const path = await resolveWorkspaceFile(segments)
  return { version: await saveTextFile(segments, path, text, version) }
}

async function revealInFileExplorer(path: string, directory: boolean) {
  if (process.platform === 'darwin') {
    await runFile('/usr/bin/open', directory ? [path] : ['-R', path], { timeout: 8000 })
  } else if (process.platform === 'win32') {
    await new Promise<void>((resolve, reject) => {
      const explorer = spawn('explorer.exe', directory ? [path] : [`/select,${path}`], { detached: true, stdio: 'ignore' })
      explorer.once('error', reject)
      explorer.once('spawn', () => { explorer.unref(); resolve() })
    })
  } else {
    await runFile('xdg-open', [directory ? path : dirname(path)], { timeout: 8000 })
  }
}

async function renameEntry(path: string, name: string, directory: boolean) {
  if (name === basename(path)) return
  const destination = join(dirname(path), name)

  // A case-only rename on a case-insensitive file system resolves to the same entry.
  if (name.toLowerCase() === basename(path).toLowerCase()
    && await lstat(destination).then((stats) => directory ? stats.isDirectory() : stats.isFile(), () => false)
    && await realpath(destination).catch(() => null) === path) {
    await rename(path, destination)
    return
  }

  if (directory) {
    const release = lockEntry(destination)
    try {
      const existing = await lstat(destination).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error
        return undefined
      })
      if (existing) throw new WorkspaceFileError('A file or folder already uses that name.', 409)
      await rename(path, destination)
    } finally {
      release()
    }
    return
  }

  try {
    // Linking first reserves the new name without replacing an existing entry.
    await link(path, destination)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new WorkspaceFileError('A file or folder already uses that name.', 409)
    }
    throw error
  }
  try {
    await unlink(path)
  } catch (error) {
    await unlink(destination)
    throw error
  }
}

export async function changeWorkspaceEntry(input: FileAction) {
  const { action, segments } = input
  if (!validPlatformSegments(segments)) throw new WorkspaceFileError('Invalid file path.', 400)
  if (action === 'rename' && !validPlatformSegments([input.name])) {
    throw new WorkspaceFileError('Enter a valid file name.', 400)
  }
  const directory = input.kind === 'directory'
  const { path } = await resolveEntry(segments, directory ? 'directory' : 'file')
  if (action === 'reveal') {
    await revealInFileExplorer(path, directory)
    return null
  }

  const release = lockEntry(path)
  try {
    if (action === 'rename') await renameEntry(path, input.name, directory)
    else await trash(path, { glob: false })
    return null
  } finally {
    release()
  }
}
