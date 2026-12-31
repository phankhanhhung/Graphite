export const kind = 'northstar.graphite.design'
export const pathFor = id => '/graphite/file-' + encodeURIComponent(id)
const fail = code => { throw Object.assign(new Error(code), { code }) }

export function routeId(path) {
  if (path === '/graphite' || path === '/graphite/new') return
  const match = /^\/graphite\/file-([^/?#]+)$/.exec(path)
  if (!match) fail('not-found')
  return decodeURIComponent(match[1])
}

// Graphite supports both the current document container and legacy JSON.
// The editor still has to finish decoding the document before it can be bound.
export function checkBytes(bytes) {
  if (!bytes?.byteLength) fail('invalid')
  const header = new TextDecoder().decode(bytes.subarray(0, 128))
  if (header.startsWith('PK\x03\x04') && header.includes('manifest.json')) return
  if (header.trimStart().startsWith('{')) return
  fail('invalid')
}

export class Design {
  constructor(host) {
    this.host = host
  }

  async open(id) {
    const { file, bytes } = await this.host.disk.open(id)
    if (file.id !== id || file.kind !== kind) fail('invalid')
    checkBytes(bytes)
    this.bind(file)
    return bytes
  }

  bind(file) {
    this.file = file
    this.base = file.revision
    this.removed = false
  }

  observe(change) {
    if (!this.file || change.id !== this.file.id) return
    if (change.type === 'removed') this.removed = true
    if (change.file && change.file.revision >= this.file.revision) this.file = change.file
  }

  get blocked() {
    if (this.host.entitlements.access() !== 'full' || this.file?.readOnly) return 'read-only'
    if (this.removed) return 'not-found'
    if (this.file?.twoVersions || this.file?.revision !== this.base) return 'stale'
    return null
  }

  async write(bytes, destination) {
    if (this.host.signal.aborted) fail('closing')
    checkBytes(bytes)
    if (this.blocked && (!destination || this.blocked === 'read-only')) fail(this.blocked)
    if (!destination && !this.file) fail('invalid')
    const { disk } = this.host
    const name = destination?.name.trim().replace(/\.graphite$/i, '').trim()
    if (destination && !name) fail('name')
    const saved = destination
      ? await disk.create(name, kind, bytes, { place: destination.place })
      : await disk.save(this.file.id, bytes, this.base)
    // A concurrent notification may have arrived while the write was in flight.
    const latest = this.file
    const removed = this.removed
    this.bind(saved)
    if (latest?.id === saved.id) {
      this.removed = removed
      if (latest.revision > saved.revision) this.file = latest
    }
    return saved
  }
}
