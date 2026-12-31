import { test } from 'node:test'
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
