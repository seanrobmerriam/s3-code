import { lstat, realpath } from 'node:fs/promises'
import { isAbsolute, join, relative, sep } from 'node:path'

export class WorkspaceFileError extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}

export function validPlatformSegments(segments: string[]) {
  return sep !== '\\' || segments.every((part) => !/[\\:]/.test(part))
}

export async function resolveEntry(segments: string[], kind: 'directory' | 'file') {
  const root = await realpath(process.cwd())
  let path = root
  for (const [index, segment] of segments.entries()) {
    path = join(path, segment)
    const stats = await lstat(path)
    const needsFile = kind === 'file' && index === segments.length - 1
    if (needsFile ? !stats.isFile() : !stats.isDirectory()) {
      throw new WorkspaceFileError(needsFile ? 'Only regular files can be edited.' : 'Folder unavailable.', 404)
    }
  }
  const canonical = await realpath(path)
  const withinRoot = relative(root, canonical)
  if (isAbsolute(withinRoot) || withinRoot === '..' || withinRoot.startsWith(`..${sep}`)) {
    throw new WorkspaceFileError('Forbidden', 403)
  }
  return { root, path: canonical }
}

