// Run in the NorthStar test shell with its simulated company Drive.
export const drive = true
export const longest = 160000

export async function walk({ page, shell }) {
  const { check, until, drive } = shell
  const status = state => shell.in('[role="status"][data-state="' + state + '"]')
  const button = action => shell.in('[data-action="' + action + '"]')
  const fileName = 'Bản vẽ thử nghiệm'
  const choose = async name => {
    await page.locator('.disk-name input').fill(name, { timeout: 10000 })
    await page.locator('.disk-foot button[type="submit"]').click()
  }
  async function open(path) {
    await shell.open(path)
    const locator = shell.in('iframe[title="Graphite"]')
    await locator.waitFor()
    const frame = await (await locator.elementHandle()).contentFrame()
    await frame.locator('[data-viewport]').first().waitFor({ timeout: 30000 })
    await frame.locator('.loading-overlay.show').first().waitFor({ state: 'hidden', timeout: 12000 })
    return frame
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
  let frame = await open('/graphite/new')
  await shell.shot('new')
  await draw(frame)
  check('drawing a rectangle adds one layer', await until(async () => await count(frame) === 1))
  await shell.shot('draw')
  await page.keyboard.press('Control+s')
  await choose(fileName)
  await status('synced').waitFor({ timeout: 14000 })
  const file = drive.files().find(f => f.name === fileName)
  check('the original Graphite container reaches Drive', file?.kind === 'northstar.graphite.design' && file.text.startsWith('PK') && file.text.includes('manifest.json'))
  const path = '/graphite/file-' + file.id
  check('the new file has a stable Home route', new URL(page.url()).pathname === path)
  frame = await open(path)
  check('reopening restores the rectangle', await until(async () => await count(frame) === 1))
  await draw(frame, 126)
  await button('save').click()
  check('saving the second layer advances the same file', await until(() => drive.files().some(f => f.id === file.id && f.revisions === 2)))
  frame = await open(path)
  check('both layers survive reload', await until(async () => await count(frame) === 2))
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
}
