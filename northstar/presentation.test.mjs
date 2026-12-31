import assert from 'node:assert/strict'
import { test } from 'node:test'
import { watchPresentation } from './presentation.js'

function setup(hidden = false) {
  const page = new EventTarget()
  const frame = new EventTarget()
  const win = new EventTarget()
  const attributes = new Set(), jobs = new Map(), calls = []
  let resize, id = 0
  const enqueue = (fn, ms) => { jobs.set(++id, { fn, ms }); return id }
  Object.assign(win, {
    ResizeObserver: class {
      constructor(fn) { resize = fn }
      observe() {}
      disconnect() { resize = null }
    },
    requestAnimationFrame: fn => enqueue(fn, 16),
    cancelAnimationFrame: id => jobs.delete(id),
    setTimeout: enqueue,
    clearTimeout: id => jobs.delete(id),
  })
  Object.assign(page, { defaultView: win, hidden })
  Object.assign(frame, {
    ownerDocument: page, isConnected: true, clientWidth: 800, clientHeight: 500,
    hasAttribute: name => attributes.has(name),
    setAttribute: name => attributes.add(name),
    removeAttribute: name => attributes.delete(name),
  })
  const view = watchPresentation(frame, {
    redraw: () => calls.push('render'),
    presented: () => calls.push('ready'),
    expired: () => calls.push('expired'),
  })
  return {
    view, calls, jobs, win,
    visible(value) { page.hidden = !value; page.dispatchEvent(new Event('visibilitychange')) },
    size(height) { frame.clientHeight = height; resize?.() },
    paint() { frame.dispatchEvent(new Event('graphite-artwork')) },
    run(ms) {
      const job = [...jobs].find(([, item]) => item.ms === ms)
      assert.ok(job, 'expected a pending callback at ' + ms)
      jobs.delete(job[0])
      job[1].fn()
    },
  }
}

test('a Drive file decoded while hidden waits for visible artwork even after a long absence', () => {
  const s = setup(true)
  s.view.loaded()
  s.paint()
  assert.equal(s.jobs.size, 0)
  s.visible(true)
  s.visible(true)
  s.run(16)
  assert.deepEqual(s.calls, ['render'])
  s.paint()
  s.paint()
  assert.deepEqual(s.calls, ['render', 'ready'])
  assert.equal(s.jobs.size, 0)
})

test('returning at the same size redraws the live editor once, including after page restoration', () => {
  const s = setup()
  s.view.loaded()
  s.run(16)
  s.paint()
  s.visible(false)
  s.visible(true)
  s.size(500)
  s.run(16)
  s.paint()
  s.win.dispatchEvent(new Event('pagehide'))
  s.win.dispatchEvent(new Event('pageshow'))
  s.run(16)
  s.paint()
  assert.deepEqual(s.calls, ['render', 'ready', 'render', 'render'])
  assert.equal(s.jobs.size, 0)
})

test('zero area, a hidden tab and unmount cancel stale frames, retries and startup errors', () => {
  const s = setup()
  s.view.loaded()
  s.size(0)
  assert.equal(s.jobs.size, 0)
  s.size(500)
  s.run(16)
  s.visible(false)
  s.paint()
  assert.equal(s.jobs.size, 0)
  s.visible(true)
  s.view.dispose()
  s.visible(false)
  s.visible(true)
  s.size(500)
  s.paint()
  assert.equal(s.jobs.size, 0)
  assert.deepEqual(s.calls, ['render'])
})

test('missing frames have bounded retries and never manufacture a ready signal', () => {
  const s = setup()
  s.view.loaded()
  for (const ms of [16, 500, 16, 2000, 16, 60000]) s.run(ms)
  assert.deepEqual(s.calls, ['render', 'render', 'render', 'expired'])
  assert.equal(s.jobs.size, 0)
  s.paint()
  assert.equal(s.calls.at(-1), 'ready')
})

test('a long download does not consume the first-paint timeout', () => {
  const s = setup()
  assert.equal(s.jobs.size, 0)
  s.size(0)
  s.size(500)
  assert.equal(s.jobs.size, 0)
  s.view.loaded()
  s.run(16)
  s.paint()
  assert.deepEqual(s.calls, ['render', 'ready'])
})
