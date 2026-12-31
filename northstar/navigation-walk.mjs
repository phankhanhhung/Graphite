// Regression walk for the real Graphite and Drive apps in a local test shell.
// Use the simulated company Drive, or set drive=false and supply both apps
// with Drive's components for the private browser disk.
export const drive = true
export const longest = 180000

export async function walk({ page, shell }) {
  const { check, until } = shell
  const name = 'SVG phẳng – 1.000 hình'
  await page.addInitScript(() => {
    window.frameElement?.addEventListener('graphite-ready', ({ detail }) => {
      const { portfolio, editor } = detail
      window.testEditor = editor
      portfolio.subscribe(state => { window.testTree = state.layerStructure })
    }, { once: true })
  })
  async function ready() {
    const iframe = shell.in('iframe:not([inert])').first()
    await iframe.waitFor({ timeout: 30000 })
    const frame = await (await iframe.elementHandle()).contentFrame()
    await frame.locator('[data-viewport-canvas]').first().waitFor({ state: 'attached', timeout: 30000 })
    await shell.in('[role=status]:not([data-state=loading])').waitFor({ timeout: 30000 })
    return frame
  }
  async function order(frame) {
    await frame.waitForFunction(() => {
      const leaves = nodes => nodes.flatMap(n => n.children.length ? leaves(n.children) : n.childrenPresent ? [] : [String(n.layerId)])
      window.testLayers = leaves(window.testTree)
      return window.testLayers.length === 1000
    }, null, { timeout: 50000, polling: 200 })
    return frame.evaluate(() => window.testLayers)
  }
  await shell.open('/graphite/new')
  const frame = await ready()
  await frame.evaluate(() => {
    let svg = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400">'
    for (let i = 0; i < 1000; i++) {
      const fill = ['#1da275', '#4b27af', '#bd7128'][i % 3]
      svg += '<rect width="14" height="15" fill="' + fill + '" x="' + i % 40 * 15 + '" y="' + Math.floor(i / 40) * 16 + '"/>'
    }
    window.testEditor.ingestPicked('Flat.svg', 'image/svg+xml', new TextEncoder().encode(svg + '</svg>'), 'Open')
  })
  const original = await order(frame)
  check('all 1,000 shapes are individually editable', new Set(original).size === 1000)
  const width = () => frame.locator('.inspector').evaluate(el => el.getBoundingClientRect().width)
  const initial = await width()
  async function resize(x, cancel) {
    const box = await frame.locator('[data-gutter-horizontal]').first().boundingBox()
    const left = box.x + box.width / 2
    const top = box.y + box.height / 2
    await page.mouse.move(left, top)
    await page.mouse.down()
    await page.mouse.move(left - x, top, { steps: 6 })
    if (cancel) await page.keyboard.press('Escape')
    await page.mouse.up()
  }
  await resize(41, true)
  check('Escape restores the starting panel width', await until(async () => Math.abs(await width() - initial) < 2))
  await resize(19, false)
  check('release commits the last pointer position', await until(async () => Math.abs(await width() - initial - 19) < 2))
  const view = await frame.locator('[data-viewport]').first().boundingBox()
  // Keep the cursor stationary outside the sample and compare the settled
  // viewport with an independent, full evaluation of the same camera.
  const clip = { x: Math.floor(view.x + view.width / 2 - 75), y: Math.floor(view.y + view.height / 2 - 60), width: 150, height: 120 }
  const pixels = () => page.screenshot({ clip })
  await page.mouse.move(view.x + 250, view.y + 230)
  await page.waitForTimeout(500)
  const before = await pixels()
  await page.mouse.down({ button: 'middle' })
  await page.mouse.move(view.x + 313, view.y + 251, { steps: 24 })
  await page.mouse.up({ button: 'middle' })
  for (let i = 0; i < 10; i++) await page.mouse.wheel(0, -12)
  await page.waitForTimeout(600)
  const after = await pixels()
  check('pan and wheel move actual artwork', !before.equals(after) && !(await frame.locator('.render-status-overlay').count()))
  await frame.evaluate(() => window.testEditor.northstarRedraw())
  await page.waitForTimeout(500)
  check('the settled camera matches a forced full render', after.equals(await pixels()))
  await shell.in('[data-action=save]').click()
  await page.locator('.disk-name input').fill(name)
  await page.locator('.disk-foot button[type=submit]').click()
  await shell.in(shell.drive ? '[data-state=synced]' : '[data-state=local]').waitFor({ timeout: 45000 })
  const path = new URL(page.url()).pathname
  const file = shell.drive?.files().find(f => f.name === name)
  await shell.shot('after-navigation')
  if (shell.drive) {
    check('Drive receives a native container once', file?.kind === 'northstar.graphite.design' && file.text.startsWith('PK') && file.revisions === 1)
    await shell.open('/graphite/file-' + file.id)
  } else {
    await page.goto(shell.origin + '/drive')
    const row = page.locator('.app-root[data-app="northstar.drive"] tr').filter({ hasText: name })
    await row.locator('button.drive-name').click({ timeout: 25000 })
  }
  const reopened = await ready()
  const restored = await order(reopened)
  check('Drive reopens the same 1,000 layer IDs in paint order', original.every((id, i) => restored[i] === id))
  check('Drive opens the original file route', path.startsWith('/graphite/file-') && new URL(page.url()).pathname === path)
  if (file) check('navigation and reopen leave the saved revision intact', shell.drive.files().find(f => f.id === file.id)?.revisions === 1)
  check('the reopened viewport has no rendering error', await reopened.locator('.render-status-overlay').count() === 0)
  await shell.shot('reopened-svg')
}
