// Optional cross-app walk. Supply both built apps and Drive's components to runWalk.
import { fileURLToPath } from 'node:url'

export async function walk({ page, shell }) {
  const graphite = page.locator('.app-root[data-app="northstar.graphite"]')
  const files = page.locator('.app-root[data-app="northstar.drive"]')
  const name = 'Thiết kế từ Drive'
  const openFrame = async () => {
    const locator = graphite.locator('iframe:not([inert])')
    await locator.waitFor({ timeout: 30000 })
    const frame = await (await locator.elementHandle()).contentFrame()
    await frame.locator('[data-viewport]').first().waitFor()
    await frame.locator('.loading-overlay.show').first().waitFor({ state: 'hidden' })
    await graphite.locator('iframe:not([inert])').waitFor()
    await frame.locator('[data-viewport-canvas]').first().waitFor({ state: 'attached' })
    return frame
  }
  await shell.open('/drive')
  await files.locator('.drive-new').click()
  const item = files.locator('.menu .item').filter({ hasText: 'Thiết kế Graphite mới' })
  await item.waitFor()
  await shell.shot('create-menu')
  await item.click()
  let frame = await openFrame()
  shell.check('Drive opens the editor at /graphite/new', new URL(page.url()).pathname === '/graphite/new')
  const area = frame.locator('[data-viewport]').first()
  const box = await area.boundingBox()
  await area.click()
  await page.keyboard.press('m')
  await page.mouse.move(box.x + 200, box.y + 220)
  await page.mouse.down()
  await page.mouse.move(box.x + 480, box.y + 370, { steps: 10 })
  await page.mouse.up()
  await frame.locator('[data-layer]').first().waitFor()
  await graphite.locator('[data-action=save]').click()
  await page.locator('.disk-name input').fill(name)
  await page.locator('.disk-foot button[type=submit]').click()
  await graphite.locator('[data-state=synced], [data-state=local]').waitFor({ timeout: 20000 })
  await shell.open('/drive')
  const row = files.locator('tr').filter({ hasText: name })
  await row.waitFor()
  shell.check('Drive displays the file type', (await row.innerText()).includes('Thiết kế Graphite'))
  await shell.shot('list')
  // A single failed request used to leave a saved drawing stuck on the startup screen.
  const requests = new Map()
  const wasm = /\/graphite_wasm_wrapper_bg-[^/]+-part\d+\.wasm$/
  const interrupt = async route => {
    const url = route.request().url()
    requests.set(url, (requests.get(url) ?? 0) + 1)
    if (url.endsWith('-part1.wasm') && requests.get(url) === 1) return route.abort('failed')
    if (url.endsWith('-part2.wasm') && requests.get(url) <= 4) {
      return route.fulfill({ status: 200, contentType: 'application/wasm', body: Buffer.from('partial') })
    }
    return route.fallback()
  }
  await page.route(wasm, interrupt)
  try {
    await row.locator('button.drive-name').click()
    const retry = graphite.locator('[data-action=retry]')
    await retry.waitFor({ timeout: 30000 })
    shell.check('an interrupted download reports its part and cannot save', (await graphite.locator('.graphics').innerText()).includes('Phần 3/') &&
      await graphite.locator('[data-action=save]').isDisabled() && await graphite.locator('[data-action=copy]').isDisabled())
    await retry.click()
    frame = await openFrame()
  } finally {
    await page.unroute(wasm, interrupt)
  }
  shell.check('automatic and manual retries retain the other WASM parts', requests.size > 3 &&
    [...requests].every(([url, count]) => count === (url.endsWith('-part1.wasm') ? 2 : url.endsWith('-part2.wasm') ? 5 : 1)))
  shell.check('Drive opens the original layer', await shell.until(async () => await frame.locator('[data-layer]').count() === 1))
  await shell.shot('from-drive')
  await shell.open('/drive')
  const sample = fileURLToPath(new URL('../demo-artwork/isometric-fountain.graphite', import.meta.url))
  await files.locator('input[type=file]').first().setInputFiles(sample)
  const uploaded = files.locator('tr').filter({ hasText: 'isometric-fountain' })
  await uploaded.locator('button.drive-name').click()
  frame = await openFrame()
  shell.check('Drive recognizes and opens a multilayer upstream .graphite file', await shell.until(async () => await frame.locator('[data-layer]').count() > 1))
  await shell.shot('sample')
}
