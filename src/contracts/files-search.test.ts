import { expect, it } from 'vitest'
import { filesSearchSchema } from './files'

it('accepts deep directory links and independently defaults invalid view options', () => {
  expect(filesSearchSchema.parse({ dir: ['src', 'components'], filter: 'drawer', sort: 'kind-desc' }))
    .toMatchObject({ dir: ['src', 'components'], filter: 'drawer', sort: 'kind-desc' })
  expect(filesSearchSchema.parse({ dir: ['..'], filter: 2, sort: 'updated' }))
    .toMatchObject({ dir: [], filter: '', sort: 'name-asc' })
})
