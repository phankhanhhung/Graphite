import { test } from 'node:test'
import { setImmediate as settle } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Design, kind, pathFor, routeId } from './drive.js'

const source = new Uint8Array(readFileSync(new URL('../demo-artwork/isometric-fountain.graphite', import.meta.url)))
const edited = new Uint8Array(readFileSync(new URL('../demo-artwork/procedural-string-lights.graphite', import.meta.url)))
const file = { id: 'abc1234', name: 'Thiết kế', kind, revision: 7 }
function setup() {
  const abort = new AbortController()
  const writes = []
  const disk = {
    open: async () => ({ file, bytes: source }),
    save: async (...args) => {
      writes.push(args)
      return { ...file, revision: 8 }
    },
    create: async (...args) => {
      writes.push(args)
      return { ...file, id: 'other', revision: 1 }
    },
  }
  const host = { disk, signal: abort.signal, entitlements: { access: () => 'full' } }
  return { abort, writes, disk, host, design: new Design(host) }
}

test('the Home manifest and file routes agree with the Drive client', () => {
  const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url)))
  const [type] = manifest.contributes.files
  assert.deepEqual(manifest.requires.features, ['drive.files'])
  assert.equal(manifest.entry.module, manifest.id + '/' + manifest.version + '/app.js')
  assert.equal(type.kind, kind)
  assert.equal(type.open.replace(':id', file.id), pathFor(file.id))
  assert.equal(routeId(pathFor(file.id)), file.id)
  assert.equal(routeId(type.new), undefined)
  assert.throws(() => routeId('/graphite/file-'), { code: 'not-found' })
})

test('open/save keeps every byte and uses the revision read', async () => {
  const { design, writes } = setup()
  assert.deepEqual(await design.open(file.id), source)
  await design.write(edited)
  assert.deepEqual(writes, [[file.id, edited, 7]])
  assert.equal(design.base, 8)
})

test('a rejected save does not consume the revision', async () => {
  const { disk, design } = setup()
  await design.open(file.id)
  disk.save = async () => { throw Error('no-room') }
  await assert.rejects(design.write(edited), /no-room/)
  assert.equal(design.base, 7)
})

test('stale edits can only be saved separately', async () => {
  const { design, writes } = setup()
  await design.open(file.id)
  design.observe({ type: 'changed', id: file.id, file: { ...file, revision: 9 } })
  await assert.rejects(design.write(edited), { code: 'stale' })
  const place = { store: 'company', at: '123' }
  await design.write(edited, { name: 'Bản sao.graphite', place })
  assert.deepEqual(writes, [['Bản sao', kind, edited, { place }]])
  assert.equal(design.file.id, 'other')
})

test('a newer revision delivered during save is still detected', async () => {
  const { design } = setup()
  await design.open(file.id)
  const pending = design.write(edited)
  design.observe({ type: 'changed', id: file.id, file: { ...file, revision: 10 } })
  await pending
  assert.equal(design.base, 8)
  assert.equal(design.blocked, 'stale')
})

test('no write after read-only access, deletion, conflict, revocation or unmount', async () => {
  for (const cause of ['read-only', 'not-found', 'stale', 'revoked', 'closing']) {
    const { design, host, abort, writes } = setup()
    await design.open(file.id)
    if (cause === 'closing') abort.abort()
    if (cause === 'revoked') host.entitlements.access = () => 'none'
    design.observe({ type: cause === 'not-found' ? 'removed' : 'changed', id: file.id,
      file: { ...file, readOnly: cause === 'read-only', twoVersions: cause === 'stale' } })
    const code = cause === 'revoked' ? 'read-only' : cause
    await assert.rejects(design.write(edited), { code })
    if (code === 'read-only') await assert.rejects(design.write(edited, { name: 'copy' }), { code })
    assert.equal(writes.length, 0)
  }
})

test('wrong kind or id, empty exports and malformed headers cannot replace a document', async () => {
  const { design, disk, writes } = setup()
  for (const bad of [{ ...file, id: 'another' }, { ...file, kind: 'other' }]) {
    disk.open = async () => ({ file: bad, bytes: source })
    await assert.rejects(design.open(file.id), { code: 'invalid' })
  }
  assert.equal(design.file, undefined)
  for (const bytes of [new Uint8Array(), new Uint8Array([80, 75, 3, 4])]) {
    await assert.rejects(design.write(bytes, { name: 'empty' }), { code: 'invalid' })
  }
  assert.equal(writes.length, 0)
})

test('a cold Drive index can finish during one bounded retry of the exact file', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { design, disk, writes } = setup()
  const statuses = [], calls = []
  const first = Promise.withResolvers()
  disk.open = async id => {
    calls.push(id)
    return calls.length === 1 ? first.promise : { file: { ...file, revision: 9 }, bytes: source }
  }
  const opening = design.open(file.id, undefined, s => statuses.push(s))
  t.mock.timers.tick(12000)
  assert.deepEqual(statuses, ['reading', 'slowRead'])
  assert.equal(design.file, undefined)
  first.reject({ code: 'unavailable', store: 'company' })
  await settle()
  t.mock.timers.tick(1499)
  assert.equal(calls.length, 1)
  t.mock.timers.tick(1)
  assert.deepEqual(await opening, source)
  assert.deepEqual(calls, [file.id, file.id])
  assert.equal(statuses.at(-1), 'retryingRead')
  assert.equal(writes.length, 0)
  await design.write(edited)
  assert.deepEqual(writes, [[file.id, edited, 9]])
})

test('an interruption retries once, never writes or falls back to a blank document', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { design, disk, writes } = setup()
  let reads = 0
  disk.open = async () => { reads++; throw { code: 'offline' } }
  const result = assert.rejects(design.open(file.id), { code: 'offline' })
  await settle()
  t.mock.timers.tick(1500)
  await result
  assert.equal(reads, 2)
  assert.equal(design.file, undefined)
  assert.equal(writes.length, 0)
})

test('no repeated reads on denial, closure, deletion or immediate unavailability', async () => {
  for (const code of ['read-only', 'closing', 'not-found', 'unavailable']) {
    const { design, disk, writes } = setup()
    let reads = 0
    disk.open = async () => { reads++; throw { code, store: 'company' } }
    await assert.rejects(design.open(file.id), { code })
    assert.equal(reads, 1)
    assert.equal(writes.length, 0)
  }
})

test('navigation cancels pending recovery before Drive can be called again', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { design, disk } = setup()
  const read = new AbortController()
  let calls = 0
  disk.open = async () => { calls++; throw { code: 'offline' } }
  const result = assert.rejects(design.open(file.id, read.signal), { code: 'closing' })
  await settle()
  read.abort()
  t.mock.timers.tick(1500)
  await result
  assert.equal(calls, 1)
})

test('a late answer cannot replace a new opening, even with the same id', async () => {
  const { design, disk, writes } = setup()
  const first = Promise.withResolvers()
  disk.open = () => first.promise
  const old = assert.rejects(design.open(file.id), { code: 'closing' })
  disk.open = async () => ({ file: { ...file, revision: 10 }, bytes: edited })
  assert.deepEqual(await design.open(file.id), edited)
  first.resolve({ file, bytes: source })
  await old
  assert.equal(design.base, 10)
  assert.equal(writes.length, 0)
})

test('refuse truncated data, a removed file or a superseded response while reading', async () => {
  for (const code of ['invalid', 'not-found', 'stale', 'read-only']) {
    const { design, disk, writes } = setup()
    const first = Promise.withResolvers()
    disk.open = () => first.promise
    const reading = design.open(file.id)
    if (code === 'not-found') design.observe({ type: 'removed', id: file.id })
    if (code === 'stale') design.observe({ type: 'changed', id: file.id, file: { ...file, revision: 8 } })
    if (code === 'read-only') design.observe({ type: 'changed', id: file.id, file: { ...file, readOnly: true } })
    first.resolve({ file: { ...file, size: source.length }, bytes: code === 'invalid' ? source.slice(0, -1) : source })
    if (code === 'read-only') {
      await reading
      await assert.rejects(design.write(edited), { code })
    } else {
      await assert.rejects(reading, { code })
      assert.equal(design.file, undefined)
    }
    assert.equal(writes.length, 0)
  }
})
