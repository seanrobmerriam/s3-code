import { chmod } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

if (process.platform === 'darwin') {
  const require = createRequire(import.meta.url)
  const root = dirname(require.resolve('node-pty/package.json'))
  const helper = join(root, 'prebuilds', `darwin-${process.arch}`, 'spawn-helper')
  try {
    await chmod(helper, 0o755)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}
