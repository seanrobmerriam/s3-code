import { createMiddleware, createServerFn } from '@tanstack/react-start'
import { getRequest, setResponseHeader } from '@tanstack/react-start/server'
import { directoryRequestSchema, fileActionSchema, readFileRequestSchema, saveFileRequestSchema } from './contracts/files'
import { changeWorkspaceEntry, listWorkspaceDirectory, readWorkspaceFile, saveWorkspaceFile } from './files.server'
import { updateCodexAccount } from './codex.server'
import { isLocalServerFunctionRequest } from './local.server'
import { WorkspaceFileError } from './workspace.server'

const localWorkspace = createMiddleware({ type: 'function' }).server(({ next }) => {
  setResponseHeader('Cache-Control', 'no-store')
  if (!isLocalServerFunctionRequest(getRequest())) {
    throw new Response('Forbidden', { status: 403, headers: { 'Cache-Control': 'no-store' } })
  }
  return next()
})

export const listDirectory = createServerFn({ method: 'GET' })
  .middleware([localWorkspace])
  .validator(directoryRequestSchema)
  .handler(({ data }) => fileResult(() => listWorkspaceDirectory(data.segments), 'Could not read this folder.'))

async function fileResult<T>(operation: () => Promise<T>, fallback: string) {
  try {
    return { ok: true, data: await operation() } as const
  } catch (error) {
    if (error instanceof WorkspaceFileError) {
      const code = error.status === 409 ? 'conflict' : error.status === 403 ? 'forbidden'
        : [400, 413, 415].includes(error.status) ? 'invalid_input' : 'unavailable'
      return { ok: false, code, message: error.message } as const
    }
    if (error instanceof Error && 'code' in error) {
      return { ok: false, code: 'unavailable', message: fallback } as const
    }
    throw error
  }
}

export const readFile = createServerFn({ method: 'GET' })
  .middleware([localWorkspace])
  .validator(readFileRequestSchema)
  .handler(({ data }) => fileResult(() => readWorkspaceFile(data.segments), 'Could not open this file.'))

export const saveFile = createServerFn({ method: 'POST' })
  .middleware([localWorkspace])
  .validator(saveFileRequestSchema)
  .handler(({ data }) => fileResult(() => saveWorkspaceFile(data), 'Could not save this file.'))


export const applyFileAction = createServerFn({ method: 'POST' })
  .middleware([localWorkspace])
  .validator(fileActionSchema)
  .handler(({ data }) => fileResult(() => changeWorkspaceEntry(data), {
    reveal: 'Could not open the system file explorer.',
    rename: 'Could not rename this entry.',
    delete: 'Could not move this entry to the trash.',
  }[data.action]))

export const getCodexStatus = createServerFn({ method: 'GET' })
  .middleware([localWorkspace])
  .handler(() => updateCodexAccount('status', getRequest().signal))

export const signInToCodex = createServerFn({ method: 'POST' })
  .middleware([localWorkspace])
  .handler(() => updateCodexAccount('login', getRequest().signal))


export const getWorkspaceCapabilities = createServerFn({ method: 'GET' })
  .handler(() => ({ fileDetails: true, providers: ['endpoint', 'codex'] } as const))
