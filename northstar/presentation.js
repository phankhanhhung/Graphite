// The decoded layer list can arrive while WebKit has suspended painting.
// Keep the editor alive and ask it to render the current graph on return.
export function watchPresentation(frame, { redraw, presented, expired }) {
  const page = frame.ownerDocument
  const win = page.defaultView
  const controller = new AbortController()
  const options = { signal: controller.signal }
  let decoded = false, first = true, suspended = true
  let animation, retry, timeout

  function cancel() {
    if (animation !== undefined) win.cancelAnimationFrame(animation)
    animation = undefined
    win.clearTimeout(retry)
    win.clearTimeout(timeout)
    frame.removeAttribute('data-awaiting-artwork')
  }

  function pause() {
    suspended = true
    cancel()
  }

  function request(attempt = 0) {
    animation = win.requestAnimationFrame(() => {
      animation = undefined
      if (page.hidden || !frame.isConnected || !frame.clientWidth || !frame.clientHeight) {
        pause()
        return
      }
      frame.setAttribute('data-awaiting-artwork', '')
      // Bound retries if the first submission ran before fonts or the surface were ready.
      if (attempt < 2) retry = win.setTimeout(() => request(attempt + 1), attempt ? 2000 : 500)
      redraw()
    })
  }

  function resume() {
    if (page.hidden || !frame.clientWidth || !frame.clientHeight) return pause()
    if (!suspended) return
    suspended = false
    if (decoded) waitForPaint()
  }

  // Network recovery can outlast a minute. Only time the first paint once
  // there is an actual design to render.
  function waitForPaint() {
    if (first) timeout = win.setTimeout(() => {
      if (!page.hidden && first) expired()
    }, 60000)
    request()
  }

  frame.addEventListener('graphite-artwork', () => {
    if (suspended || page.hidden || !frame.hasAttribute('data-awaiting-artwork')) return
    cancel()
    if (first) {
      first = false
      presented()
    }
  }, options)
  page.addEventListener('visibilitychange', resume, options)
  win.addEventListener('pagehide', pause, options)
  win.addEventListener('pageshow', resume, options)
  const size = new win.ResizeObserver(resume)
  size.observe(frame)
  resume()
  return {
    loaded() {
      if (decoded) return
      decoded = true
      if (!suspended) waitForPaint()
    },
    dispose() {
      controller.abort()
      size.disconnect()
      pause()
    },
  }
}
