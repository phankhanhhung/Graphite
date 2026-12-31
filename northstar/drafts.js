import { Design, checkBytes, pathFor } from './drive.js'

// Home calls unmount before it aborts host.signal. Serialize each edited tab
// by ID, including background tabs, without writing to any existing Drive file.
export async function keepDrafts(host, session, t) {
  session.closing = true
  const results = await Promise.allSettled(session.docs.filter(doc => !doc.is_saved && session.touched.has(doc.id)).map(async doc => {
    let timer
    try {
      const bytes = await new Promise((resolve, reject) => {
        session.snapshots.set(doc.id, content => resolve(new Uint8Array(content)))
        timer = setTimeout(() => reject(Error('Export timed out')), 8000)
        session.editor.northstarSnapshot(doc.id)
      })
      checkBytes(bytes)
      const name = session.links.get(doc.id)?.file?.name ?? doc.name
      await host.disk.held.put([{ key: ['draft', crypto.randomUUID()], value: { name, bytes, time: Date.now() } }])
    } finally {
      clearTimeout(timer)
      session.snapshots.delete(doc.id)
    }
  }))
  const failed = results.some(row => row.status === 'rejected')
  if (results.length) host.notify({ level: failed ? 'error' : 'info', message: t(failed ? 'draftFailed' : 'kept') })
}

// Restore only as a separate file. A draft may predate other edits on Drive.
export function draftList(host, dialog, toggle, t) {
  const { held, pickPlace } = host.disk
  const report = () => host.notify({ level: 'error', message: t('refused') })
  function button(key, action) {
    const el = document.createElement('button')
    el.textContent = t(key)
    el.onclick = async () => {
      el.disabled = true
      try { await action() } catch { report() } finally { el.disabled = false }
    }
    return el
  }
  async function refresh(open = false) {
    const rows = await held.rows('draft')
    if (host.signal.aborted) return
    toggle.hidden = !rows.length
    toggle.textContent = t('drafts') + ' (' + rows.length + ')'
    if (!open || !rows.length) return
    dialog.replaceChildren()
    const heading = document.createElement('strong')
    heading.textContent = t('drafts')
    dialog.append(heading)
    for (const { key, value } of rows.sort((a, b) => b.value.time - a.value.time)) {
      const row = document.createElement('div')
      const title = document.createElement('span')
      title.textContent = value.name + ' · ' + new Date(value.time).toLocaleString(host.locale)
      row.append(title, button('recover', async () => {
        dialog.close()
        const destination = pickPlace ? await host.disk.pickPlace(value.name) : { name: value.name }
        if (!destination) return
        const copy = await new Design(host).write(value.bytes, destination)
        await held.put([{ key }])
        await refresh()
        if (!host.signal.aborted) host.navigation.go(pathFor(copy.id))
      }), button('discard', async () => {
        if (!window.confirm(t('confirm'))) return
        await held.put([{ key }])
        dialog.close()
        await refresh(true)
      }))
      dialog.append(row)
    }
    dialog.append(button('close', () => dialog.close()))
    if (!dialog.open) dialog.showModal()
  }
  toggle.onclick = () => refresh(true).catch(report)
  refresh().catch(report)
  return () => refresh(dialog.open).catch(report)
}
