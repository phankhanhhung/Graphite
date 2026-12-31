import html, { prepareEngine } from './engine-html.js'
import { Design, pathFor, routeId } from './drive.js'
import { draftList, keepDrafts } from './drafts.js'
import { watchPresentation } from './presentation.js'

const base = new URL('./engine/', import.meta.url).href.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')
// Firefox can preload module and stylesheet URLs against the host route
// before applying <base> to srcdoc. Give the preload scanner the same URL.
const srcdoc = html
  .replace(/\b(src|href)="\.\/assets\//g, (_, attr) => attr + '="' + base + 'assets/')
  .replace('<head>', '<head><base href="' + base + '">')
const labels = {
  new: ['Mới', 'New'], open: ['Mở từ Drive', 'Open from Drive'], save: ['Lưu', 'Save'], copy: ['Lưu thành…', 'Save as…'],
  untitled: ['Thiết kế mới', 'New design'], loading: ['Đang mở…', 'Opening…'], saving: ['Đang lưu…', 'Saving…'],
  empty: ['Chưa mở thiết kế', 'No design open'], newFile: ['Chưa lưu vào Drive', 'Not saved to Drive'],
  edited: ['Có thay đổi chưa lưu', 'Unsaved changes'], synced: ['Đã lưu trên Drive', 'Saved on Drive'],
  local: ['Đã lưu trên máy', 'Saved on this device'], waiting: ['Đã lưu trên máy, chờ đồng bộ', 'Saved locally, sync pending'],
  pending: ['Drive chưa nhận tệp, bản trên máy vẫn còn', 'Drive refused the file, local copy retained'],
  drafts: ['Bản nháp', 'Drafts'], recover: ['Lưu bản sao…', 'Save a copy…'], discard: ['Xóa', 'Delete'],
  confirm: ['Xóa vĩnh viễn bản nháp này?', 'Permanently delete this draft?'], close: ['Đóng', 'Close'],
  kept: ['Đã giữ bản nháp trên máy này', 'Draft saved on this device'],
  draftFailed: ['Không giữ được bản nháp trên máy', 'Unable to keep the local draft'],
  leave: ['Bỏ thay đổi chưa lưu và rời bản vẽ?', 'Discard unsaved changes and leave?'],
  failed: ['Không mở được thiết kế', 'Unable to open design'], refused: ['Chưa lưu được. Hãy thử lại.', 'Save failed. Please retry.'],
  graphics: ['WebGL 2 chưa sẵn sàng', 'WebGL 2 is unavailable'],
  graphicsHelp: [
    'Graphite cần WebGL 2 để vẽ. Hãy bật tăng tốc đồ họa nếu có, khởi động lại trình duyệt hoặc mở trên thiết bị hỗ trợ WebGL 2.',
    'Graphite needs WebGL 2 to draw. Enable graphics acceleration if available, restart the browser or open on a device that supports WebGL 2.',
  ],
  retry: ['Thử lại', 'Retry'],
  reading: ['Đang đọc bản vẽ từ Drive…', 'Opening the drawing from Drive…'],
  retryingRead: ['Đang kết nối lại với Drive…', 'Reconnecting to Drive…'],
  slowRead: ['Drive đang phản hồi chậm', 'Drive is slow to respond'],
  slowReadHelp: ['Bạn có thể đợi hoặc thử mở lại cùng tệp. Bản gốc vẫn được giữ nguyên.', 'Wait or retry opening the same file. The original is unchanged.'],
  offline: ['Mất kết nối với Drive', 'Lost connection to Drive'],
  unavailable: ['Drive chưa sẵn sàng', 'Drive is unavailable'],
  readFailed: ['Chưa mở được bản vẽ', 'Could not open the drawing'],
  readHelp: ['Chưa ghi thay đổi nào vào tệp. Bạn có thể thử lại hoặc mở tệp khác từ Drive.', 'Nothing was written to the file. Retry or open another file from Drive.'],
  changed: ['Bản vẽ đã thay đổi trong khi mở', 'The drawing changed while opening'],
  download: ['Đã tạm dừng tải Graphite', 'Graphite download paused'],
  part: ['Phần', 'Part'],
  network: ['Kết nối bị gián đoạn', 'Connection interrupted'],
  size: ['Dữ liệu nhận được không đủ hoặc sai kích thước', 'Incomplete or incorrectly sized response'],
  timeout: ['Không nhận được dữ liệu trong 12 giây', 'No data received for 12 seconds'],
  resume: ['Các phần đã tải xong vẫn được giữ. Thử lại để tải tiếp.', 'Completed parts are still available. Retry to continue.'],
  name: ['Tên tệp không hợp lệ', 'Invalid filename'], cancelled: ['Đã hủy lưu', 'Save cancelled'],
  stale: ['Tệp đã thay đổi. Hãy lưu thành bản mới.', 'File changed elsewhere. Save as a new file.'],
  invalid: ['Tệp Graphite không hợp lệ', 'Invalid Graphite file'], 'read-only': ['Chỉ đọc', 'Read only'],
  'not-found': ['Không tìm thấy tệp', 'File not found'], 'no-room': ['Drive đã đầy', 'Drive is full'],
  'browser-full': ['Bộ nhớ trình duyệt đã đầy', 'Browser storage is full'],
}
const ui = `<style>
  :host{display:flex;flex:1;min-height:0;min-width:0;color:#f5f6f8;background:#24262b;font:13px system-ui,sans-serif}
  section{display:flex;flex-direction:column;flex:1;min-width:0;min-height:0}
  header{display:flex;align-items:center;flex-wrap:wrap;gap:6px;padding:7px 12px;background:#202226;border-bottom:1px solid #40434a}
  header svg{width:24px;height:24px}strong{font-size:15px;letter-spacing:-.3px}
  .name{padding:2px 12px;border-left:1px solid #4c545a;margin-left:8px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:30vw}
  [role=status]{color:#b6c3d2;font-size:12px;margin-right:auto;padding-right:12px}
  [data-state=edited],[data-state=waiting],[data-state=stale],[data-state=pending]{color:#ffd399}
  [data-state=synced],[data-state=local]{color:#96dbbe}
  button{font:inherit;font-weight:500;cursor:pointer;padding:6px 10px;border:1px solid #494e58;border-radius:6px;color:inherit;background:#353941}
  button:hover:enabled{background:#494f5b}button:disabled{opacity:.48;cursor:default}
  button:focus-visible{outline:2px solid #8ac2ff;outline-offset:1px}
  button[data-action=drafts]{color:#ffd399}
  dialog{background:#252a30;color:inherit;border:1px solid #485059;border-radius:12px;max-width:min(570px,90vw);padding:18px}
  dialog::backdrop{background:#10151a99}
  dialog div{display:flex;gap:10px;align-items:center;padding:12px 0;border-bottom:1px solid #485059}
  dialog span{flex:1;min-width:120px;overflow-wrap:anywhere}dialog>button{margin-top:12px;float:right}
  button[data-action=save],.graphics button{color:white;background:#1160cd;border-color:#337cda}
  button[data-action=save]:hover:enabled,.graphics button:hover:enabled{background:#2975dc}
  iframe:not([hidden]){flex:1;display:block;width:100%;border:0;min-height:0;background:#222}
  .graphics{margin:auto;max-width:30rem;padding:24px;text-align:center;line-height:1.6}
  .graphics h2{font-size:18px;margin:0}.graphics p{color:#ced7dc;margin:8px 0 18px}
  @media(max-width:720px){header{padding:5px 6px;gap:4px}button{padding:5px 8px}.name{max-width:42vw}[role=status]{flex:1 0 100%;order:2}strong{margin-right:auto}}
</style><section>
<header>
  <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#76dfc0" d="m2 2 15 4 5 10-6 6-10-5z"/><path stroke="#1c2024" stroke-width="1.6" d="m2 2 10 10m5 10 5-5"/><circle cx="12" cy="12" r="2" fill="#1c2024"/></svg>
  <strong>Graphite</strong><span class="name"></span><span role="status"></span>
  <button hidden data-action="drafts"></button><button data-action="new"></button><button data-action="open"></button><button data-action="copy"></button><button data-action="save"></button>
</header><div hidden class="graphics"><h2></h2><p></p><button data-action="retry"></button></div><dialog></dialog></section>`

// Safari can return a lost context instead of null. Passing it to the WASM
// renderer traps in glow when it enumerates extensions, before the editor exists.
function graphicsReady() {
  try {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const gl = canvas.getContext('webgl2')
    if (!gl || gl.isContextLost() || !gl.getSupportedExtensions()) return false
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return true
  } catch {
    return false
  }
}

export default {
  mount(host, target, route) {
    const shadow = target.attachShadow({ mode: 'open' })
    shadow.innerHTML = ui
    let language = host.locale?.startsWith('vi') ? 'vi' : 'en'
    const t = key => labels[key][language === 'vi' ? 0 : 1]
    const status = shadow.querySelector('[role=status]')
    const title = shadow.querySelector('.name')
    const graphics = shadow.querySelector('.graphics')
    const buttons = {}
    for (const button of shadow.querySelectorAll('button')) {
      const action = button.dataset.action
      buttons[action] = button
      button.textContent = t(action)
    }
    const { disk, navigation, signal } = host
    let current
    const active = s => current === s && !signal.aborted && !s.closed
    const dirty = s => s.docs.some(doc => !doc.is_saved && s.touched.has(doc.id))
    const busy = s => s.writes.size > 0
    const linkFor = (s, id) => {
      if (!s.links.has(id)) s.links.set(id, new Design(host))
      return s.links.get(id)
    }
    function show(s) {
      if (!active(s)) return
      const doc = s.doc
      const design = doc && linkFor(s, doc.id)
      const file = design?.file
      const blocked = design?.blocked
      const writing = doc && s.writes.has(doc.id)
      const readOnly = blocked === 'read-only' || host.entitlements.access() !== 'full'
      const state = s.read || s.error || (!s.presented ? 'loading' : !doc ? 'empty' : writing ? 'saving' : blocked || (!doc.is_saved ? 'edited' :
        !file ? 'newFile' : file.notTaken ? 'pending' : file.waitingSince != null ? 'waiting' : file.store === 'private' ? 'local' : 'synced'))
      title.textContent = file?.name ?? doc?.name ?? ''
      title.title = title.textContent
      status.textContent = t(state)
      status.dataset.state = state
      const readPanel = s.read && s.read !== 'reading' && s.read !== 'retryingRead'
      graphics.hidden = state !== 'graphics' && !s.paused && !readPanel
      s.frame.hidden = !!s.paused
      if (readPanel) {
        graphics.querySelector('h2').textContent = t(s.read)
        graphics.querySelector('p').textContent = t(s.read === 'slowRead' ? 'slowReadHelp' : 'readHelp')
      } else if (s.paused) {
        const { part, count, reason } = s.paused
        const message = Object.hasOwn(labels, reason) ? t(reason) : reason
        graphics.querySelector('h2').textContent = t('download')
        graphics.querySelector('p').textContent = `${t('part')} ${part}/${count} · ${message}. ${t('resume')}`
      } else if (!graphics.hidden) {
        graphics.querySelector('h2').textContent = t('graphics')
        graphics.querySelector('p').textContent = t('graphicsHelp')
      }
      buttons.new.disabled = !graphics.hidden || (!s.presented && !s.error) || readOnly
      buttons.open.disabled = (!graphics.hidden && !readPanel) || busy(s) || !disk?.pickFile
      buttons.save.disabled = !doc || !s.presented || writing || !!blocked || !disk
      buttons.copy.disabled = !doc || !s.presented || writing || readOnly || !disk
      s.frame.inert = !s.presented || readOnly
    }
    function report(s, error, fallback) {
      if (!active(s)) return
      s.error = Object.hasOwn(labels, error?.code) ? error.code : fallback
      show(s)
      host.notify({ level: 'error', message: t(s.error) })
    }

    async function save(s, data) {
      const id = data.document_id
      const design = s.links.get(id)
      let error
      try {
        if (!s.ready || !design || !s.docs.some(doc => doc.id === id)) throw Error('Unknown document')
        if (design.blocked === 'read-only') throw Object.assign(Error(), { code: 'read-only' })
        const bytes = new Uint8Array(data.content)
        let destination
        if (!design.file || data.save_as) {
          const name = (design.file?.name ?? data.name.replace(/\.graphite$/i, '')) || t('untitled')
          destination = disk.pickPlace ? await disk.pickPlace(name) : { name }
          if (!destination) {
            error = ''
            return
          }
        }
        if (!active(s)) return
        const saved = await design.write(bytes, destination)
        if (!active(s)) return
        if (s.doc?.id === id) address(s, pathFor(saved.id))
      } catch (reason) {
        report(s, reason, 'refused')
        error = t(s.error || 'refused')
      } finally {
        if (active(s)) s.editor.northstarSaveResult(id, error)
      }
    }
    function address(s, path) {
      if (path === s.path) return
      s.path = path
      navigation.go(path, { replace: true })
    }
    function ready(s, { editor, portfolio, setLocale }) {
      if (!active(s) || s.editor) return
      s.editor = editor
      s.setLocale = setLocale
      setLocale(language)
      s.unsubscribe = portfolio.subscribe(state => {
        if (!active(s)) return
        s.docs = state.documents
        const doc = s.docs[state.activeDocumentIndex]
        if (!s.ready) {
          if (!doc || state.loadingDocuments.has(doc.id)) return
          // Only the launch document can claim the file. No keyboard, mouse or
          // drop input is allowed into the frame until its decode has completed.
          if (s.initial.file && doc.name !== s.initial.file.name) {
            report(s, null, 'invalid')
            return
          }
          s.links.set(doc.id, s.initial)
          s.ready = true
          s.presentation.loaded()
        }
        if (s.doc?.id !== doc?.id) {
          s.error = null
          const file = doc && linkFor(s, doc.id).file
          if (s.doc) address(s, file ? pathFor(file.id) : '/graphite/new')
        }
        s.doc = doc
        if (doc && (state.layerStructure.length || s.links.get(doc.id)?.file)) s.touched.add(doc.id)
        for (const d of s.docs) linkFor(s, d.id)
        for (const id of s.links.keys()) if (!s.docs.some(d => d.id === id) && !s.writes.has(id)) s.links.delete(id)
        show(s)
      })
      if (s.initial.file) editor.ingestPicked(s.initial.file.name + '.graphite', '', s.bytes, 'Open')
      else editor.northstarNew(t('untitled'))
      s.bytes = null
    }
    function releaseEngine(s) {
      clearTimeout(s.expiry)
      s.engine?.cancel()
      s.engine = null
    }
    function dispose(s) {
      if (!s || s.closed) return
      s.closed = true
      s.reader?.abort()
      releaseEngine(s)
      s.presentation?.dispose()
      s.unsubscribe?.()
      s.frame.remove()
    }
    async function start(path, reuse = false) {
      // Only an explicit retry of the very same read can inherit static code.
      // Always create a fresh Design and reacquire its revision from Drive.
      const engine = reuse && current?.path === path ? current.engine : null
      if (engine) current.engine = null
      dispose(current)
      const frame = document.createElement('iframe')
      frame.title = 'Graphite'
      const s = current = { path, frame, engine, initial: new Design(host), links: new Map(), writes: new Map(), docs: [], touched: new Set(), snapshots: new Map() }
      show(s)
      try {
        const id = routeId(path)
        if (!graphicsReady()) {
          releaseEngine(s)
          s.error = 'graphics'
          show(s)
          return
        }
        if (id) {
          s.reader = new AbortController()
          // Give local reads and immediate refusals a head start. Never start
          // the iframe (or enable input) until the requested bytes are valid.
          const warm = setTimeout(() => {
            if (active(s) && !s.engine && AbortSignal.any && !navigator.connection?.saveData) s.engine = prepareEngine()
          }, 150)
          try {
            s.bytes = await s.initial.open(id, s.reader.signal, state => {
              s.read = state
              show(s)
            })
          } catch (error) {
            if (!active(s) || error?.code === 'closing') return
            const code = error?.code
            s.read = code === 'stale' ? 'changed' : ['offline', 'unavailable', 'invalid', 'not-found', 'read-only'].includes(code) ? code : 'readFailed'
            if (s.engine && (code === 'offline' || code === 'unavailable')) {
              s.expiry = setTimeout(() => releaseEngine(s), 60000)
            } else releaseEngine(s)
            show(s)
            return
          } finally {
            clearTimeout(warm)
          }
          s.read = null
          show(s)
        }
        if (!active(s)) return
        frame.addEventListener('graphite-wasm', event => {
          if (!active(s) || !s.engine) return
          const request = event.detail
          request.prepared = s.engine.take(request.progress, request.resume).finally(() => releaseEngine(s))
        }, { once: true })
        frame.addEventListener('graphite-download-paused', event => {
          if (!active(s) || s.ready || s.paused) return
          event.preventDefault()
          s.paused = event.detail
          s.error = 'download'
          show(s)
        })
        frame.addEventListener('graphite-ready', event => {
          setTimeout(() => ready(s, event.detail), 0)
        }, { once: true })
        frame.addEventListener('graphite-save', event => {
          if (!active(s)) return
          const id = event.detail.document_id
          if (s.closing) {
            s.snapshots.get(id)?.(event.detail.content)
            return
          }
          s.error = null
          const writing = save(s, event.detail)
          s.writes.set(id, writing)
          show(s)
          writing.finally(() => {
            if (s.writes.get(id) === writing) s.writes.delete(id)
            show(s)
          })
        })
        const source = srcdoc.replace('<html>', '<html lang="' + language + '">')
        frame.srcdoc = language === 'vi' ? source.replace('Starting Graphite', 'Đang khởi động Graphite').replace('Starting…', 'Đang khởi động…') : source
        shadow.querySelector('section').append(frame)
        s.presentation = watchPresentation(frame, {
          redraw: () => { if (active(s) && !s.closing) s.editor.northstarRedraw() },
          presented() {
            if (!active(s)) return
            s.presented = true
            if (s.error === 'failed') s.error = null
            show(s)
          },
          expired: () => { if (!s.error) report(s, null, 'failed') },
        })
      } catch (error) {
        report(s, error, 'failed')
      }
    }
    const drafts = disk?.held && draftList(host, shadow.querySelector('dialog'), buttons.drafts, t)
    buttons.retry.onclick = () => {
      if (active(current) && current.read && !graphics.hidden) {
        void start(current.path, true)
        return
      }
      if (active(current) && current.paused) {
        const { retry } = current.paused
        current.paused = null
        current.error = null
        show(current)
        retry()
        return
      }
      if (current.error === 'graphics' && !current.ready) void start(current.path)
    }
    window.addEventListener('online', () => {
      if (current?.paused?.reason === 'network' || current?.read === 'offline') buttons.retry.click()
    }, { signal })
    buttons.new.onclick = () => current.ready ? current.editor.northstarNew(t('untitled')) : navigation.go('/graphite/new')
    buttons.open.onclick = async () => {
      const s = current
      try {
        const file = await disk.pickFile()
        if (file && active(s)) navigation.go(pathFor(file.id))
      } catch (error) { report(s, error, 'failed') }
    }
    buttons.save.onclick = () => current.editor.northstarSave(false)
    buttons.copy.onclick = () => current.editor.northstarSave(true)
    window.addEventListener('keydown', event => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 's') return
      event.preventDefault()
      if (!event.repeat) (event.shiftKey ? buttons.copy : buttons.save).click()
    }, { signal })
    window.addEventListener('beforeunload', event => {
      if (dirty(current) || busy(current)) {
        event.preventDefault()
        event.returnValue = true
      }
    }, { signal })
    const stop = disk?.watch(change => {
      if (!current) return
      for (const design of new Set([current.initial, ...current.links.values()])) design.observe(change)
      show(current)
    })
    const close = () => {
      stop?.()
      dispose(current)
      shadow.replaceChildren()
    }
    signal.addEventListener('abort', close, { once: true })
    void start(route.path)
    return {
      setLocale(locale) {
        language = locale.startsWith('vi') ? 'vi' : 'en'
        for (const [action, button] of Object.entries(buttons)) button.textContent = t(action)
        drafts?.()
        current.setLocale?.(language)
        show(current)
      },
      navigate({ path }) {
        if (path === current.path) return
        if (busy(current) || (dirty(current) && !window.confirm(t('leave')))) {
          navigation.go(current.path, { replace: true })
          return
        }
        void start(path)
      },
      async unmount() {
        const s = current
        s.frame.inert = true
        await Promise.allSettled(s.writes.values())
        if (active(s) && s.ready && disk?.held && dirty(s)) await keepDrafts(host, s, t)
        close()
      },
    }
  },
}
