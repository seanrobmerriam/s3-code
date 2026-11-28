import { execFile, spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { link, lstat, open, readdir, realpath, rename, unlink } from 'node:fs/promises'
import { basename, dirname, join, sep } from 'node:path'
import { promisify } from 'node:util'
import trash from 'trash'
import { directoryRequestSchema, fileCommandSchema } from './contracts/files'
import { isLocalRequest } from './local.server'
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

function fileError(error: unknown, fallback: string, status: number) {
  return error instanceof WorkspaceFileError
    ? new Response(error.message, { status: error.status })
    : new Response(fallback, { status })
}

export async function handleFiles(request: Request) {
  if (!isLocalRequest(request)) return new Response('Forbidden', { status: 403 })
  const parsed = directoryRequestSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success || !validPlatformSegments(parsed.data.segments)) return new Response('Invalid directory path.', { status: 400 })

  const { segments } = parsed.data
  try {
    const { root, path } = await resolveEntry(segments, 'directory')
    const entries = (await readdir(path, { withFileTypes: true }))
      .map((entry) => ({
        name: entry.name,
        kind: entry.isDirectory() ? 'directory' : entry.isSymbolicLink() ? 'link' : 'file',
      }))
      .sort((a, b) => Number(b.kind === 'directory') - Number(a.kind === 'directory')
        || a.name.localeCompare(b.name) || (a.name < b.name ? -1 : Number(a.name > b.name)))

    return Response.json({ name: basename(root) || root, entries }, {
      headers: { 'Cache-Control': 'no-store' },
    })
  } catch (error) {
    return fileError(error, 'Could not read this folder.', 404)
  }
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

export async function handleFile(request: Request) {
  if (!isLocalRequest(request)) return new Response('Forbidden', { status: 403 })
  const parsed = fileCommandSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return new Response('Invalid file request.', { status: 400 })
  const input = parsed.data
  const { action, segments } = input
  if (!validPlatformSegments(segments)) return new Response('Invalid file path.', { status: 400 })
  if (action === 'rename' && !validPlatformSegments([input.name])) {
    return new Response('Enter a valid file name.', { status: 400 })
  }
  if (action === 'save' && Buffer.byteLength(input.text, 'utf8') > maxFileBytes) {
    return new Response('This file exceeds the 2 MB editor limit.', { status: 413 })
  }

  const directory = 'kind' in input && input.kind === 'directory'
  try {
    const { path } = await resolveEntry(segments, directory ? 'directory' : 'file')
    const headers = { 'Cache-Control': 'no-store' }
    if (action === 'read') {
      const file = await readTextFile(path)
      return Response.json({ text: file.text, version: file.version }, { headers })
    }
    if (action === 'save') {
      return Response.json({ version: await saveTextFile(segments, path, input.text, input.version) }, { headers })
    }
    if (action === 'reveal') {
      await revealInFileExplorer(path, directory)
    } else {
      const release = lockEntry(path)
      try {
        if (action === 'rename') await renameEntry(path, input.name, directory)
        else await trash(path, { glob: false })
      } finally {
        release()
      }
    }
    return new Response(null, { status: 204, headers })
  } catch (error) {
    const entry = directory ? 'folder' : 'file'
    const messages: Record<string, string> = {
      read: 'Could not open this file.',
      save: 'Could not save this file.',
      reveal: 'Could not open the system file explorer.',
      rename: `Could not rename this ${entry}.`,
      delete: `Could not move this ${entry} to the trash.`,
    }
    const status = (error as NodeJS.ErrnoException).code === 'ENOENT' ? 404 : 500
    return fileError(error, messages[action], status)
  }
}
