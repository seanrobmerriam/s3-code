import { Link } from '@tanstack/react-router'
import {
  columnFilteringFeature, createFilteredRowModel, createSortedRowModel,
  filterFn_includesString, rowSortingFeature, sortFn_alphanumeric, tableFeatures, useTable, type ColumnDef,
} from '@tanstack/react-table'
import type { z } from 'zod'
import type { DirectoryEntry, filesSearchSchema } from '../contracts/files'

type FilesSearch = z.output<typeof filesSearchSchema>
const features = tableFeatures({
  columnFilteringFeature,
  rowSortingFeature,
  filteredRowModel: createFilteredRowModel(),
  sortedRowModel: createSortedRowModel(),
  filterFns: { includesString: filterFn_includesString },
  sortFns: { alphanumeric: sortFn_alphanumeric },
})
const columns = [
  { accessorKey: 'name', header: 'Name', filterFn: 'includesString', sortFn: 'alphanumeric' },
  { accessorKey: 'kind', header: 'Type', sortFn: 'alphanumeric' },
] satisfies ColumnDef<typeof features, DirectoryEntry>[]

export function FilesTable({ search, entries, editorPath, onOpenFile }: {
  search: FilesSearch
  entries: DirectoryEntry[]
  editorPath?: string
  onOpenFile: (segments: string[]) => void
}) {
  const sortColumn = search.sort.startsWith('kind') ? 'kind' : 'name'
  const desc = search.sort.endsWith('desc')
  const table = useTable({
    features, columns, data: entries,
    state: { sorting: [{ id: sortColumn, desc }], columnFilters: [{ id: 'name', value: search.filter }] },
    getRowId: (entry) => JSON.stringify([...search.dir, entry.name]),
  })
  const rows = table.getRowModel().rows
  if (!rows.length) return <p role="status">{search.filter ? 'No matching files.' : 'This folder is empty.'}</p>

  return (
    <table className="files-details-table">
      <thead>
        {table.getHeaderGroups().map((group) => (
          <tr key={group.id}>
            {group.headers.map((header) => (
              <th key={header.id} scope="col" aria-sort={sortColumn === header.column.id ? (desc ? 'descending' : 'ascending') : undefined}>
                <table.FlexRender header={header} />
              </th>
            ))}
          </tr>
        ))}
      </thead>
      <tbody>
        {rows.map((row) => {
          const { name, kind } = row.original
          const segments = [...search.dir, name]
          return (
            <tr key={row.id} data-selected={row.id === editorPath}>
              <td>{kind === 'directory'
                ? <Link to="/files" search={{ ...search, dir: segments, filter: '' }}>{name}</Link>
                : kind === 'file' ? <button type="button" onClick={() => onOpenFile(segments)}>{name}</button>
                  : name}</td>
              <td>{kind === 'directory' ? 'Folder' : kind === 'link' ? 'Link' : 'File'}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
