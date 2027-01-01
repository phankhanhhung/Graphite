import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate as settle } from 'node:timers/promises'
import { gzipSync } from 'node:zlib'
import { loadWasmParts, prepareWasm } from '../frontend/src/utility-functions/wasm-parts.ts'

const ok = () => new Response('abc')
const stalled = signal => new Promise((_, reject) => {
  signal.addEventListener('abort', () => reject(signal.reason), { once: true })
})

function network(t, respond) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, { cache, signal, priority }) => {
    calls.push([url, cache, priority])
    return respond(url, signal, calls.length)
  })
  const advance = async ms => {
    await settle()
    t.mock.timers.tick(ms)
    await settle()
  }
  return { calls, advance }
}

test('a broken stream and a truncated last part recover in order without double-counting bytes', async t => {
  const { calls, advance } = network(t, (url, signal, n) => {
    if (url === 'first') return ok()
    if (url === 'middle' && n <= 3) {
      return new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('de'))
          setImmediate(() => controller.error(new TypeError('connection reset')))
        },
      }))
    }
    return new Response(url === 'middle' ? 'def' : n <= 3 ? 'g' : 'gh')
  })
  const progress = []
  const result = loadWasmParts(['first', 'middle', 'last'], 8, 3, p => progress.push(p))
  await settle()
  await advance(499)
  assert.equal(calls.length, 3)
  assert.equal(progress.at(-1), 6 / 8)
  await advance(1)
  assert.equal(new TextDecoder().decode(await result), 'abcdefgh')
  assert.deepEqual(calls.filter(([, cache]) => cache === 'reload').map(([url]) => url).sort(), ['last', 'middle'])
  assert.equal(calls.length, 5)
  assert.ok(progress.every((p, i) => p > (progress[i - 1] ?? 0) && p <= 1))
  assert.equal(progress.at(-1), 1)
})

test('reuse the complete cached part and bypass the cache for a partial one', async t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'caches')
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'caches', original)
    else delete globalThis.caches
  })
  globalThis.caches = { match: async url => new Response(url === 'first' ? 'ab' : 'de') }
  const { calls } = network(t, ok)
  const parts = await loadWasmParts(['first', 'last'], 5, 3)
  assert.equal(new TextDecoder().decode(parts), 'abcde')
  assert.deepEqual(calls, [['first', 'reload', 'auto']])
})

test('connection loss retries only three times with backoff, then reports failure', async t => {
  const { calls, advance } = network(t, () => { throw new TypeError('offline') })
  const rejected = assert.rejects(loadWasmParts(['a'], 3, 3), /offline/)
  for (const [i, delay] of [500, 1500, 3000].entries()) {
    await advance(delay - 1)
    assert.equal(calls.length, i + 1)
    await advance(1)
  }
  await rejected
  assert.equal(calls.length, 4)
})

test('a stalled request is aborted after 12 idle seconds and retried', async t => {
  let first
  const { calls, advance } = network(t, (url, signal, n) => {
    if (n > 1) return ok()
    first = signal
    return stalled(signal)
  })
  const result = loadWasmParts(['a'], 3, 3)
  await advance(11999)
  assert.equal(first.aborted, false)
  await advance(1)
  assert.equal(first.aborted, true)
  await advance(500)
  assert.equal((await result).length, 3)
  assert.equal(calls.length, 2)
})

test('retry a temporary server error', async t => {
  const { calls, advance } = network(t, (_, signal, n) => n === 1 ? new Response(null, { status: 503 }) : ok())
  const result = loadWasmParts(['a'], 3, 3)
  await advance(500)
  assert.equal(new TextDecoder().decode(await result), 'abc')
  assert.deepEqual(calls, [['a', 'default', 'auto'], ['a', 'reload', 'auto']])
})

for (const status of [403, 404, 503]) {
  const headers = status === 503 ? { 'Retry-After': '60' } : {}
  test(`stop on HTTP ${status}${status === 503 ? ' with Retry-After' : ''} and cancel siblings`, async t => {
    let other
    const { calls } = network(t, (url, signal) => {
      if (url === 'missing') return new Response(null, { status, headers })
      other = signal
      return stalled(signal)
    })
    await assert.rejects(loadWasmParts(['pending', 'missing'], 6, 3), new RegExp('HTTP ' + status))
    assert.equal(other.aborted, true)
    assert.equal(calls.length, 2)
  })
}

test('wait for the storage worker to recover before retrying its 503', async t => {
  const { calls, advance } = network(t, (_, signal, n) => n === 1
    ? new Response(null, { status: 503, headers: { 'Retry-After': '5' } }) : ok())
  const result = loadWasmParts(['a'], 3, 3)
  await advance(4999)
  assert.equal(calls.length, 1)
  await advance(1)
  assert.equal(new TextDecoder().decode(await result), 'abc')
  assert.equal(calls.length, 2)
})

test('resume in place after repeated interruption, retaining every verified slice', async t => {
  let resume
  const { calls, advance } = network(t, (url, signal, n) => {
    if (url === 'b' && n <= 6) return new Response('x')
    return new Response(url.repeat(3))
  })
  const progress = []
  const result = loadWasmParts(['a', 'b', 'c'], 9, 3, n => progress.push(n), (part, reason) => {
    assert.equal(part, 2)
    assert.equal(reason, 'size')
    return new Promise(resolve => { resume = resolve })
  })
  for (const ms of [500, 1500, 3000]) await advance(ms)
  assert.equal(calls.length, 6)
  assert.equal(progress.at(-1), 7 / 9)
  resume()
  assert.equal(new TextDecoder().decode(await result), 'aaabbbccc')
  assert.deepEqual(calls.at(-1), ['b', 'reload', 'auto'])
  assert.equal(calls.length, 7)
  assert.equal(progress.at(-1), 1)
})

test('bound parallel downloads even when the build contains many small slices', async t => {
  let inFlight = 0, peak = 0
  network(t, async url => {
    peak = Math.max(peak, ++inFlight)
    await settle()
    inFlight--
    return new Response(url)
  })
  const urls = [...'abcdefghijk']
  const bytes = await loadWasmParts(urls, urls.length, 1)
  assert.equal(new TextDecoder().decode(bytes), urls.join(''))
  assert.equal(peak, 3)
})

const moduleBytes = Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0)

test('compile while Drive is slow, hand off one module and catch up progress without refetching', async t => {
  const { calls, advance } = network(t, () => new Response(moduleBytes))
  const engine = prepareWasm(['code'], 8, 8)
  await advance(1000)
  assert.deepEqual(calls, [['code', 'default', 'low']])
  const progress = []
  assert.ok(await engine.take(p => progress.push(p), assert.fail) instanceof WebAssembly.Module)
  assert.deepEqual(progress, [1])
  assert.equal(calls.length, 1)
  engine.cancel()
})

test('a speculative failure waits for the actual editor before showing Retry and keeps good parts', async t => {
  const { calls, advance } = network(t, (url, signal, n) => {
    if (url === 'header') return new Response(moduleBytes.slice(0, 4))
    return new Response(n <= 5 ? 'x' : moduleBytes.slice(4))
  })
  const engine = prepareWasm(['header', 'version'], 8, 4)
  for (const ms of [500, 1500, 3000]) await advance(ms)
  assert.equal(calls.length, 5)
  const paused = []
  const module = await engine.take(undefined, async (...why) => paused.push(why))
  assert.ok(module instanceof WebAssembly.Module)
  assert.deepEqual(paused, [[2, 'size']])
  assert.equal(calls.filter(([url]) => url === 'header').length, 1)
  assert.deepEqual(calls.at(-1), ['version', 'reload', 'auto'])
  engine.cancel()
})

test('leaving during a slow read aborts every in-flight part and cannot start another', async t => {
  const active = []
  const { calls, advance } = network(t, (_, signal) => {
    active.push(signal)
    return stalled(signal)
  })
  const engine = prepareWasm(['a', 'b', 'c', 'd'], 8, 2)
  await settle()
  engine.cancel()
  await advance(15000)
  assert.equal(calls.length, 3)
  assert.ok(active.every(s => s.aborted))
  await assert.rejects(engine.take(undefined, assert.fail), { name: 'AbortError' })
})

test('download fragmented gzip once per part and report only expanded bytes', async t => {
  const { calls } = network(t, url => {
    const bytes = gzipSync(url === 'a.wasm.gz' ? 'abc' : 'de')
    return new Response(new ReadableStream({
      start(controller) {
        for (const byte of bytes) controller.enqueue(Uint8Array.of(byte))
        controller.close()
      },
    }))
  })
  const progress = []
  const result = await loadWasmParts(['a.wasm.gz', 'b.wasm.gz'], 5, 3, p => progress.push(p))
  assert.equal(new TextDecoder().decode(result), 'abcde')
  assert.equal(calls.length, 2)
  assert.ok(progress.every((p, i) => p > (progress[i - 1] ?? 0) && p <= 1))
  assert.equal(progress.at(-1), 1)
})

test('retry only damaged gzip slices, with limits before and after decoding', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, { cache }) => {
    calls.push([url, cache])
    if (cache === 'reload') return new Response(gzipSync('abc'))
    if (url === 'broken.wasm.gz') return new Response(gzipSync('abc').subarray(0, -1))
    if (url === 'packed.wasm.gz') return new Response(new Uint8Array(65540))
    if (url === 'expanded.wasm.gz') return new Response(gzipSync('abcd'))
    return new Response(gzipSync('xyz'))
  })
  const parts = ['ok', 'broken', 'packed', 'expanded'].map(s => s + '.wasm.gz')
  const result = await loadWasmParts(parts, 12, 3)
  assert.equal(new TextDecoder().decode(result), 'xyzabcabcabc')
  assert.equal(calls.length, 7)
  assert.deepEqual(calls.filter(([, cache]) => cache === 'reload').map(([url]) => url).sort(), parts.slice(1).sort())
})

test('compressed network chunks reset the idle timeout and cancellation stops loading', async t => {
  let feed, request
  const { calls, advance } = network(t, (_, signal) => {
    request = signal
    return new Response(new ReadableStream({
      start(controller) {
        feed = controller
        signal.addEventListener('abort', () => controller.error(signal.reason), { once: true })
      },
    }))
  })
  const engine = prepareWasm(['a.wasm.gz'], 8, 8)
  await advance(8000)
  feed.enqueue(Uint8Array.of(31, 139))
  await advance(8000)
  assert.equal(request.aborted, false)
  engine.cancel()
  await assert.rejects(engine.take(undefined, assert.fail), { name: 'AbortError' })
  assert.equal(request.aborted, true)
  assert.equal(calls.length, 1)
})
