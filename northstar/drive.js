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

// Home can still be fetching the first Drive index when it returns 'unavailable'.
// A slow read remains valid until the user retries or leaves. Disk.open has no
// abort option, so an abandoned response must never acquire a write base.
async function readDesign(host, id, signal, status) {
  const active = () => {
    if (signal.aborted || host.signal.aborted) fail('closing')
  }
  for (let attempt = 0; ; attempt++) {
    active()
    if (!attempt) status('reading')
    let slow = false
    const timer = setTimeout(() => {
      slow = true
      if (!signal.aborted && !host.signal.aborted) status('slowRead')
    }, 12000)
    try {
      const result = await host.disk.open(id)
      active()
      return result
    } catch (error) {
      active()
      // Drive already retries interrupted transfers. Allow one new open
      // after those attempts, or after the first index timed out. Never
      // repeat writes, refusals, or an immediate service/permission error.
      const interrupted = error?.code === 'offline' || (slow && error?.code === 'unavailable' && error.store === 'company')
      if (attempt || !interrupted || globalThis.navigator?.onLine === false) throw error
    } finally {
      clearTimeout(timer)
    }
    status('retryingRead')
    await new Promise(resolve => setTimeout(resolve, 1500))
  }
}

export class Design {
  constructor(host) {
    this.host = host
  }

  async open(id, signal = this.host.signal, status = () => {}) {
    const pending = this.pending = { id }
    try {
      const { file, bytes } = await readDesign(this.host, id, signal, status)
      if (this.pending !== pending || signal.aborted || this.host.signal.aborted) fail('closing')
      if (file?.id !== id || file.kind !== kind || !Number.isSafeInteger(file.revision) ||
          (file.size !== undefined && bytes?.byteLength !== file.size)) fail('invalid')
      checkBytes(bytes)
      if (pending.removed) fail('not-found')
      if (pending.file?.revision > file.revision) fail('stale')
      this.bind(file)
      if (pending.file?.revision === file.revision) {
        this.file = { ...pending.file, readOnly: pending.file.readOnly || file.readOnly, twoVersions: pending.file.twoVersions || file.twoVersions }
      }
      return bytes
    } finally {
      if (this.pending === pending) this.pending = undefined
    }
  }

  bind(file) {
    this.file = file
    this.base = file.revision
    this.removed = false
  }

  observe(change) {
    if (this.pending?.id === change.id) {
      if (change.type === 'removed') this.pending.removed = true
      if (change.file && (!this.pending.file || change.file.revision >= this.pending.file.revision)) this.pending.file = change.file
    }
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
