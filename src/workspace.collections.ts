import { workspaceSnapshotSchema, type WorkspaceSnapshot } from './contracts/workspace'
import { createCollection, createIndexedDB, createTransaction, indexedDBCollectionOptions } from '@tanstack/react-db'
import { importWorkspaceRecords, legacyWorkspaceKey, workspaceRecordKey, workspaceRecordSchema, workspaceRecords, workspaceSnapshot } from './workspace.migration'

const databaseName = 's3-code-workspace'
const storeName = 'records'
const writeLock = `${databaseName}:write`

export async function openWorkspaceCollections({
  idbFactory,
  readLegacy = () => localStorage.getItem(legacyWorkspaceKey),
}: {
  idbFactory?: IDBFactory
  readLegacy?: () => string | null
} = {}) {
  const db = await createIndexedDB({ name: databaseName, version: 1, stores: [storeName], idbFactory })
  const records = createCollection(indexedDBCollectionOptions({
    db,
    name: storeName,
    schema: workspaceRecordSchema,
    getKey: workspaceRecordKey,
  }))

  async function close() {
    try {
      await records.cleanup()
    } finally {
      db.close()
    }
  }

  function update(change: (snapshot: WorkspaceSnapshot) => WorkspaceSnapshot) {
    return navigator.locks.request(writeLock, async () => {
      const persisted = await records.utils.exportData()
      const stored = new Map(persisted.map((row) => [workspaceRecordKey(row), row]))
      if (records.size !== stored.size || persisted.some((row) =>
        JSON.stringify(records.get(workspaceRecordKey(row))) !== JSON.stringify(row))) {
        await records.reload()
      }
      const next = workspaceSnapshotSchema.parse(change(workspaceSnapshot(persisted)))
      const rows = workspaceRecords(next)
      const remaining = new Set(rows.map(workspaceRecordKey))
      const transaction = createTransaction({
        autoCommit: false,
        mutationFn: ({ transaction }) => records.utils.acceptMutations(transaction),
      })
      transaction.mutate(() => {
        for (const row of rows) {
          const key = workspaceRecordKey(row)
          const previous = stored.get(key)
          if (!previous) records.insert(row)
          else if (JSON.stringify(previous) !== JSON.stringify(row)) {
            records.update(key, (draft) => { Object.assign(draft, row) })
          }
        }
        for (const key of stored.keys()) {
          if (!remaining.has(key)) records.delete(key)
        }
      })
      await transaction.commit()
      return next
    })
  }

  try {
    // Hold the lock until both the imported records and their completion marker are durable.
    await navigator.locks.request(writeLock, async () => {
      const persisted = await records.utils.exportData()
      if (!persisted.some(({ kind }) => kind === 'selection')) {
        await records.utils.importData(importWorkspaceRecords(readLegacy()))
      }
    })
    await records.preload()
    return { records, close, update }
  } catch (error) {
    await close()
    throw error
  }
}
