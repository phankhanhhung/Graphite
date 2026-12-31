// Local test shell only. The private disk is scoped to this browser and origin.
import { parseArgs } from 'node:util'
import { existsSync, readFileSync } from 'node:fs'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const { values } = parseArgs({ options: {
  shell: { type: 'string' },
  drive: { type: 'string' },
  port: { type: 'string', default: '4517' },
} })
const { serveShell } = await import(values.shell
  ? pathToFileURL(resolve(values.shell, 'src/index.mjs')).href
  : '@northstar/test-shell')

function built(repo) {
  const folder = resolve(repo, 'dist/version')
  const manifest = JSON.parse(readFileSync(join(folder, 'manifest.json'), 'utf8'))
  return { folder, manifest }
}
const apps = [built(fileURLToPath(new URL('../', import.meta.url)))]
let components
if (values.drive) {
  apps.push(built(values.drive))
  const root = resolve(values.drive, '.northstar/components')
  components = {
    async get(key) {
      const file = resolve(root, key)
      const name = relative(root, file)
      if (!name || name.startsWith('..') || isAbsolute(name) || !existsSync(file)) return null
      return readFileSync(file)
    },
  }
}
const server = await serveShell({ apps, components, port: Number(values.port) })
console.log('Graphite • ' + server.origin + '/graphite/new')
if (values.drive) console.log('Drive • ' + server.origin + '/drive')
process.once('SIGINT', () => void server.close())
