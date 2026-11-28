import { createCollection, createIndexedDB, indexedDBCollectionOptions } from '@tanstack/react-db'
import { importWorkspaceRecords, legacyWorkspaceKey, workspaceRecordKey, workspaceRecordSchema } from './workspace.migration'

const databaseName = 's3-code-workspace'
const storeName = 'records'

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

  try {
    // Hold the lock until both the imported records and their completion marker are durable.
    await navigator.locks.request(`${databaseName}:initialize`, async () => {
      const persisted = await records.utils.exportData()
      if (!persisted.some(({ kind }) => kind === 'selection')) {
        await records.utils.importData(importWorkspaceRecords(readLegacy()))
      }
    })
    await records.preload()
    return { records, close }
  } catch (error) {
    await close()
    throw error
  }
}
