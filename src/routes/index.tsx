import { createFileRoute } from '@tanstack/react-router'
import { Workspace } from '../components/workspace'
import { workspaceSearchSchema } from '../contracts/workspace'

export const Route = createFileRoute('/')({
  validateSearch: workspaceSearchSchema,
  component: Workspace,
})
