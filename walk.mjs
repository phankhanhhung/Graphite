// Run in the NorthStar test shell with its simulated company Drive.
export const drive = true
export const longest = 160000

export async function walk({ page, shell }) {
  const { check, until, drive } = shell
  const status = state => shell.in('[role="status"][data-state="' + state + '"]')
  const button = action => shell.in('[data-action="' + action + '"]')
  const fileName = 'File'
  const language = async locale => {
    await page.locator('.topbar select').first().selectOption(locale)
    await frame.getByText(locale === 'vi' ? 'Tệp' : 'File', { exact: true }).first().waitFor()
    check('Home switches the same editor to ' + locale, await frame.locator('html').getAttribute('lang') === locale &&
      await button('save').innerText() === (locale === 'vi' ? 'Lưu' : 'Save'))
  }
  const choose = async name => {
    await page.locator('.disk-name input').fill(name, { timeout: 10000 })
    await page.locator('.disk-foot button[type="submit"]').click()
  }
  async function open(path) {
    await shell.open(path)
    return readyFrame()
  }
  async function readyFrame() {
    const locator = shell.in('iframe[title="Graphite"]')
    await locator.waitFor()
    const frame = await (await locator.elementHandle()).contentFrame()
    await frame.locator('[data-viewport]').first().waitFor({ timeout: 30000 })
    await frame.locator('.loading-overlay.show').first().waitFor({ state: 'hidden', timeout: 12000 })
    await frame.locator('[data-viewport-canvas]').first().waitFor({ state: 'attached', timeout: 12000 })
    await shell.in('[role="status"]:not([data-state="loading"])').waitFor({ timeout: 12000 })
    return frame
  }
  async function resumeCanvas() {
    // A hidden surface may lose its drawing buffer without a change in geometry.
    return shell.in('iframe[title="Graphite"]').evaluate(async iframe => {
      const canvas = () => iframe.contentDocument.querySelector('[data-viewport-canvas]')
      const original = canvas()
      if (!original?.width || !original.height) return false
      const restored = new Promise(resolve => {
        const timeout = setTimeout(() => resolve(false), 8000)
        iframe.addEventListener('graphite-artwork', () => {
          clearTimeout(timeout)
          resolve(canvas() === original && original.width > 0 && original.height > 0)
        }, { once: true })
      })
      original.width = original.width
      iframe.style.display = 'none'
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
      iframe.style.removeProperty('display')
      return restored
    })
  }
  const count = frame => frame.locator('[data-layer]').count()
  async function draw(frame, offset = 0) {
    const area = frame.locator('[data-viewport]').first()
    const box = await area.boundingBox()
    const x = box.x + box.width * 0.36 + offset
    const y = box.y + box.height * 0.38
    await area.click()
    await page.keyboard.press('m')
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 100, y + 74, { steps: 7 })
    await page.mouse.up()
    await page.keyboard.press('Escape')
  }
  async function sizeDock(page,frame,width) {
    const gutter = frame.locator('[data-gutter-horizontal]').first()
    const dock = frame.locator('.inspector').first()
    const start = await gutter.boundingBox()
    const before = await dock.boundingBox()
    const x = start.x + start.width / 2
    const y = start.y + start.height / 3
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + before.width - width, y, { steps: 7 })
    await page.mouse.up()
    await page.mouse.move(420, 84)
    await frame.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
    return (await dock.boundingBox()).width
  }
  async function clipped(frame) {
    return frame.evaluate(() => {
      const elements = document.querySelectorAll('.inspector .text-label, .inspector .field-input label, .inspector .widget-span.row, .inspector .radio-input, .layers .control-bar .widget-span, .layers .control-bar label')
      return [...elements].filter(e => e.getClientRects().length && e.textContent.trim() &&
        (e.clientWidth === 0 || e.scrollWidth > e.clientWidth + 2 || e.scrollHeight > e.clientHeight + 2)).map(e => e.textContent.trim().slice(0, 52))
    })
  }
  let frame = await open('/graphite/new')
  await language('vi')
  const shelf = frame.locator('.tool-shelf .tools .icon-button')
  const pen = shelf.filter({ has: frame.locator('.ns-tool-pen') })
  await pen.click()
  const selected = tool => tool.evaluate(el => el.classList.contains('emphasized') &&
    getComputedStyle(el).backgroundColor === 'rgb(38, 103, 173)' &&
    getComputedStyle(el.querySelector('svg')).color === 'rgb(255, 255, 255)')
  check('the pen shows the active tile', await until(() => selected(pen)))
  const select = shelf.filter({ has: frame.locator('.ns-tool-select') })
  await select.click()
  check('switching tools transfers the active tile', await until(async () => await selected(select) && !(await selected(pen))))
  const modes = frame.locator('.control-bar .radio-input button[data-tooltip-label^="Render Mode"] svg')
  check('normal, outline, pixels and SVG have distinct icons',
    await modes.evaluateAll(icons => new Set(icons.map(icon => icon.innerHTML)).size === 4))
  const initialSize = page.viewportSize()
  try {
    await page.setViewportSize({ width: 900, height: 510 })
    check('the last row of compact tools clears the color controls and keeps full click targets',
      await until(() => shelf.evaluateAll(tools => tools.length >= 15 && tools.every(tool => {
        const box = tool.getBoundingClientRect()
        const icon = tool.querySelector('svg')?.getBoundingClientRect()
        return box.width === 32 && box.height === 32 && icon?.width === 20 && icon.height === 20 &&
          tool.contains(document.elementFromPoint(box.left + 16, box.bottom - 2))
      }))))
    await shell.shot('compact-tools')
  } finally {
    await page.setViewportSize(initialSize)
  }
  await frame.getByText('Tệp', { exact: true }).first().click()
  await frame.getByText('Tùy chọn…', { exact: true }).first().click()
  await frame.getByText('Tùy chọn trình biên tập', { exact: true }).waitFor()
  await language('en')
  await frame.getByText('Editor Preferences', { exact: true }).waitFor()
  await frame.getByText('Editor Preferences', { exact: true }).click()
  await page.keyboard.press('Escape')
  await language('vi')
  await shell.shot('new')
  await draw(frame)
  check('drawing a rectangle adds one layer', await until(async () => await count(frame) === 1))
  await frame.getByText('Hình chữ nhật', { exact: true }).first().waitFor()
  await frame.locator('[data-tooltip-label="Rectangle"]').first().hover()
  await frame.getByText('Vẽ hình chữ nhật theo chiều rộng và cao đã chọn, có thể bo góc.', { exact: true }).first().waitFor({ timeout: 6500 })
  await shell.shot('node-help')
  const originalWidth = (await frame.locator('.inspector').first().boundingBox()).width
  check('drag the inspector down to 178 px', Math.abs(await sizeDock(page, frame, 178) - 178) < 2)
  check('a second quick drag does not reset the inspector', Math.abs(await sizeDock(page, frame, 206) - 206) < 2)
  await sizeDock(page, frame, 205)
  check('fine adjustments keep the requested width', Math.abs(await sizeDock(page, frame, 203) - 203) < 2)
  await frame.locator('[data-gutter-horizontal]').first().dblclick()
  check('double-click still restores the default width', await until(async () =>
    Math.abs((await frame.locator('.inspector').first().boundingBox()).width - originalWidth) < 2))
  await sizeDock(page, frame, 178)
  await frame.locator('.inspector').getByText('Tịnh tiến', { exact: true }).first().scrollIntoViewIfNeeded()
  check('Vietnamese labels and coordinate controls fit a narrow dock', (await clipped(frame)).length === 0)
  await shell.shot('narrow')
  const layerName = f => f.locator('[data-layer-name-input]').first()
  check('the default layer label is localized', await layerName(frame).getAttribute('placeholder') === 'Lớp mới')
  await sizeDock(page, frame, 206)
  const chain = frame.locator('[data-layer-chain]').first()
  await language('en')
  const height = (await chain.boundingBox()).height
  await language('vi')
  await frame.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
  check('the icon row keeps its height when the translated name leaves no room for icons',
    height > 0 && (await chain.boundingBox()).height === height)
  await sizeDock(page, frame, 178)
  await frame.locator('.layer-name').first().dblclick()
  await layerName(frame).fill('Save')
  await layerName(frame).press('Enter')
  await language('en')
  await frame.getByText('Rectangle', { exact: true }).first().waitFor()
  check('English labels fit after switching the narrow dock', (await clipped(frame)).length === 0)
  await sizeDock(page, frame, 206)
  check('English opacity label fits near the split between one and two columns', (await clipped(frame)).length === 0)
  check('unsaved work remains open in English', await count(frame) === 1 && await status('edited').isVisible())
  await language('vi')
  check('a user-provided layer name is never translated', await layerName(frame).inputValue() === 'Save')
  await sizeDock(page, frame, originalWidth)
  await frame.getByText('Tệp', { exact: true }).first().click()
  await frame.getByText('Đóng', { exact: true }).first().click()
  await frame.getByText(/có thay đổi chưa lưu/).first().waitFor({ timeout: 5000 })
  await frame.getByText('Hủy', { exact: true }).first().click()
  check('cancel the localized unsaved changes warning without losing work', await count(frame) === 1)
  await frame.getByText('Tệp', { exact: true }).first().click()
  await frame.getByText('Xuất…', { exact: true }).first().click()
  await frame.getByText('Hệ số tỉ lệ', { exact: true }).waitFor()
  await shell.shot('export')
  await page.keyboard.press('Escape')
  await shell.shot('draw')
  check('the export dialog leaves exactly one layer before save', await count(frame) === 1)
  await frame.getByText('Sơ đồ nút', { exact: true }).first().click()
  const graph = await frame.locator('[data-viewport]').first().boundingBox()
  await page.mouse.click(graph.x + 280, graph.y + 160, { button: 'right' })
  await frame.getByPlaceholder('Tìm kiếm…').first().waitFor()
  await page.keyboard.type('hinh chu nhat')
  await frame.locator('[data-menu-list-row]').filter({ hasText: 'Hình chữ nhật' }).first().waitFor()
  check('unaccented Vietnamese node search finds the translated action', await frame.locator('[data-menu-list-row]').first().innerText().then(text => text.includes('Hình chữ nhật')))
  check('the inspector translates the node type but keeps its alias', await frame.getByText('Gộp (Save)', { exact: true }).first().isVisible())
  await shell.shot('node-search')
  await page.keyboard.press('Escape')
  await frame.getByText('Sơ đồ nút', { exact: true }).first().click()
  const saveKey = await frame.evaluate(() => navigator.userAgent.includes('Mac') ? 'Meta+s' : 'Control+s')
  await page.keyboard.press(saveKey)
  await choose(fileName)
  await status('synced').waitFor({ timeout: 14000 })
  const file = drive.files().find(f => f.name === fileName)
  check('the original Graphite container reaches Drive', file?.kind === 'northstar.graphite.design' && file.text.startsWith('PK') && file.text.includes('manifest.json'))
  const path = '/graphite/file-' + file.id
  check('the new file has a stable Home route', new URL(page.url()).pathname === path)
  frame = await open(path)
  check('reopening restores the rectangle', await until(async () => await count(frame) === 1))
  check('Drive, tab and layer names round-trip verbatim', await shell.in('.name').innerText() === fileName &&
    await frame.locator('[data-tab]').getByText(fileName, { exact: true }).count() === 1 && await layerName(frame).inputValue() === 'Save')
  await status('synced').waitFor()
  const renamed = 'Lớp – Đà Nẵng'
  await frame.locator('.layer-name').first().dblclick()
  await layerName(frame).fill(renamed)
  await layerName(frame).press('Enter')
  check('renaming a saved layer marks it unsaved without writing to Drive',
    await until(() => status('edited').isVisible()) && drive.files().find(f => f.id === file.id)?.revisions === 1)
  await language('en')
  const sample = 'Tiếng Việt – Nguyễn Thị Ánh, đường phố'
  const area = frame.locator('[data-viewport]').first()
  const box = await area.boundingBox()
  await area.click()
  await page.keyboard.press('t')
  await page.mouse.click(box.x + box.width * 0.48, box.y + box.height * 0.55)
  await page.keyboard.insertText(sample)
  await page.keyboard.press('Escape')
  const textValue = async f => f.locator('.inspector textarea').evaluateAll(inputs => inputs.map(input => input.value))
  check('Vietnamese text entered in English mode', await until(async () => (await textValue(frame)).includes(sample)))
  check('restoring the viewport preserves unsaved text and does not write to Drive',
    await resumeCanvas() && await status('edited').isVisible() && (await textValue(frame)).includes(sample)
    && drive.files().find(f => f.id === file.id)?.revisions === 1)
  check('the text toolbar leaves the graph switch visible', await frame.locator('.document .control-bar').first()
    .evaluate(bar => bar.scrollWidth <= bar.clientWidth + 1 && bar.scrollHeight <= bar.clientHeight + 1))
  check('the local font resolved', await until(async () => await frame.getByText('Lato', { exact: true }).count() > 0 &&
    !await frame.getByText(/Nodes? Failed/).count()))
  await button('save').click()
  check('saving the second layer advances the same file', await until(() => drive.files().some(f => f.id === file.id && f.revisions === 2)))
  frame = await open(path)
  check('both layers survive reload', await until(async () => await count(frame) === 2))
  check('the saved layer name survives reopening', await frame.locator('[data-layer-name-input]')
    .evaluateAll((inputs, label) => inputs.some(input => input.value === label), renamed))
  await language('vi')
  await frame.locator('[data-layer]').filter({ has: frame.locator('[data-layer-name-input]:placeholder-shown') }).first().locator('.layer-name').click()
  check('reopened text retains every accent', await until(async () => (await textValue(frame)).includes(sample)))
  const boxes = frame.locator('.checkbox-input input:not(:checked) + label .icon-label')
  check('unchecked boxes do not show a replacement glyph', await boxes.count() > 0 &&
    await boxes.evaluateAll(icons => icons.every(icon => !icon.textContent.includes('�'))))
  check('Vietnamese text node has a font and no resource warning', await until(async () =>
    await frame.getByText('Lato', { exact: true }).count() > 0 && !await frame.getByText(/nút gặp lỗi/).count()))
  await shell.shot('reopened-text')
  await shell.shot('reopened')
  await button('copy').click()
  await choose('Bản sao')
  check('Save As preserves the original revision', await until(() => drive.files().length === 2 && drive.files().some(f => f.id === file.id && f.revisions === 2)))
  await status('synced').waitFor()
  await draw(frame, -126)
  await status('edited').waitFor()
  await page.locator('.rail .rail-item[href="/"]').click()
  await shell.in('iframe').waitFor({ state: 'detached', timeout: 14000 })
  await open('/graphite/new')
  await button('drafts').click()
  await shell.shot('draft')
  await shell.in('dialog div button').first().click()
  await choose('Khôi phục')
  check('leaving Home keeps a draft without modifying either saved file',
    await until(() => drive.files().some(f => f.name === 'Khôi phục') && drive.files().find(f => f.name === 'Bản sao')?.revisions === 1))
  const restored = drive.files().find(f => f.name === 'Khôi phục')
  frame = await open('/graphite/file-' + restored.id)
  check('the recovered copy has the last unsaved layer', await until(async () => await count(frame) === 3))
  drive.access(file.id, true)
  await open(path)
  check('read-only file cannot be overwritten', await until(async () => await button('save').isDisabled() && await status('read-only').isVisible()))
  const bad = drive.put('Broken', file.kind, 'broken')
  await shell.open('/graphite/file-' + bad)
  check('invalid file is refused without writing', await until(() => status('invalid').isVisible()) && drive.text(bad) === 'broken')
  // A non-null WebGL context with no extensions list traps the renderer in Safari on GPU-less Macs.
  await page.addInitScript(() => {
    if (window !== window.top) return
    const proto = HTMLCanvasElement.prototype
    const get = proto.getContext
    proto.getContext = function (type, ...args) {
      if (type !== 'webgl2') return get.call(this, type, ...args)
      proto.getContext = get
      return { isContextLost: () => false, getSupportedExtensions: () => null }
    }
  })
  await shell.open('/graphite/file-' + file.id)
  await status('graphics').waitFor()
  await page.locator('.topbar select').first().selectOption('vi')
  await shell.in('.graphics p').getByText(/tăng tốc đồ họa/).waitFor()
  check('unavailable graphics blocks writes before starting WASM', await button('save').isDisabled() &&
    await button('copy').isDisabled() && !await shell.in('iframe').count())
  await page.locator('.topbar select').first().selectOption('en')
  await shell.in('.graphics p').getByText(/graphics acceleration/).waitFor()
  await button('retry').click()
  const recovered = await readyFrame()
  check('graphics retry reopens the requested revision without saving', await until(async () => await count(recovered) === 2) &&
    drive.files().find(f => f.id === file.id)?.revisions === 2)
}
