// SPDX-License-Identifier: GPL-3.0-only

import { expect, test, type Page } from '@playwright/test'
import { unzipSync } from 'fflate'
import { readFile } from 'node:fs/promises'
import pkg from '../../package.json' with { type: 'json' }

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const canvas = (p: Page) => p.locator('canvas[data-ready]')
const ready = (p: Page) => expect(canvas(p)).toHaveAttribute('data-ready', 'true')
const label = (p: Page, name: string) => p.getByLabel(name, { exact: true })
async function save(p: Page) {
  const pending = p.waitForEvent('download')
  await p.getByRole('button', { name: /保存场景/ }).click()
  const download = await pending
  expect(download.suggestedFilename()).toMatch(/\.lightdraw\.json$/)
  return readFile(await download.path())
}
async function open(p: Page, data: Buffer) {
  const pick = p.waitForEvent('filechooser')
  await p.getByRole('button', { name: /打开场景/ }).click()
  await (
    await pick
  ).setFiles({ name: 'test.lightdraw.json', mimeType: 'application/json', buffer: data })
}
test.beforeEach(async ({ page: p }) => {
  await p.goto('/')
  await ready(p)
})

test('offers the matching source and licenses without downloading them on startup', async ({
  page: p,
}, testInfo) => {
  const resources = await p.evaluate(() =>
    performance.getEntriesByType('resource').map((r) => r.name),
  )
  expect(resources.some((url) => url.endsWith('/source.zip'))).toBe(false)
  await expect(p.locator('header .brand small')).toHaveText(pkg.version)
  await p.locator('header .brand').click()
  const dialog = p.getByRole('dialog')
  await expect(dialog.locator('.brand small')).toHaveText(`v${pkg.version}`)
  await expect(dialog.getByRole('link', { name: 'GPL-3.0-only' })).toHaveAttribute(
    'href',
    '/LICENSE.txt',
  )
  const license = await p.request.get('/LICENSE.txt')
  expect(await license.text()).toBe(await readFile('LICENSE', 'utf8'))
  const notices = await p.request.get('/THIRD_PARTY.txt')
  expect(await notices.text()).toContain('lucide-react')
  expect(await notices.text()).toContain('react-dom')
  const pending = p.waitForEvent('download')
  await dialog.getByRole('link', { name: '下载本版源码' }).click()
  const archive = testInfo.outputPath('source.zip')
  const download = await pending
  expect(download.suggestedFilename()).toMatch(/^lightdraw-.*-source\.zip$/)
  await download.saveAs(archive)
  const bytes = await readFile(archive)
  expect(bytes.equals(await readFile('artifacts/cloudflare-pages/wwwroot/source.zip'))).toBe(true)
  const contents = unzipSync(bytes)
  const entries = Object.keys(contents).map((name) => name.replace(/^LightDraw\//, ''))
  expect(entries).toEqual(
    expect.arrayContaining([
      'LICENSE',
      'package-lock.json',
      'engine/Cargo.lock',
      'scripts/build-cloudflare-pages.sh',
      'engine/src/lib.rs',
      'src/App.tsx',
      'src/simulation/simulation.worker.ts',
    ]),
  )
  expect(
    entries.some((name) => /(^|\/)(\.env|\.git\/|node_modules\/|target\/|artifacts\/)/.test(name)),
  ).toBe(false)
  for (const file of ['src/App.tsx', 'engine/src/lib.rs', 'LICENSE']) {
    const source = Buffer.from(contents['LightDraw/' + file])
    expect(source.equals(await readFile(file))).toBe(true)
  }
})

test('dismisses the example picker on Escape, outside clicks and workspace changes', async ({
  page: p,
}) => {
  const picker = button(p, '示例场景')
  await picker.click()
  await expect(picker).toHaveAttribute('aria-expanded', 'true')
  await p.keyboard.press('Escape')
  await expect(picker).toHaveAttribute('aria-expanded', 'false')
  await picker.click()
  await p.locator('footer').click()
  await expect(picker).toHaveAttribute('aria-expanded', 'false')
  await picker.click()
  await button(p, '静电场').click()
  await expect(picker).toHaveAttribute('aria-expanded', 'false')
  await expect(picker).toHaveText('电偶极子')
})

test('real Wasm and picture export for each canvas, preserving state across tabs', async ({
  page: p,
}) => {
  for (const [tab, param, value] of [
    ['几何光学', '焦距', '244'],
    ['静电场', '电荷量', '2'],
    ['静磁场', '电流', '-3'],
  ]) {
    await button(p, tab).click()
    await label(p, param).fill(value)
    await label(p, param).press('Enter')
    await expect(label(p, param)).toHaveValue(value)
    await ready(p)
    await expect(p.locator('nav [aria-pressed=true] .dirty')).toBeVisible()
    const png = p.waitForEvent('download')
    await button(p, '导出 PNG').click()
    const bytes = await readFile(await (await png).path())
    expect(bytes.subarray(1, 4).toString()).toBe('PNG')
    expect(bytes.length).toBeGreaterThan(35000)
    expect(bytes.readUInt32BE(16)).toBe(Math.round((await canvas(p).boundingBox())!.width) * 2)
  }
  await expect(p.locator('.dirty')).toHaveCount(3)
  await button(p, '几何光学').click()
  await expect(label(p, '焦距')).toHaveValue('244')
  await p.keyboard.press('Control+z')
  await expect(label(p, '焦距')).toHaveValue('280')
  await p.keyboard.press('Control+Shift+z')
  await expect(label(p, '焦距')).toHaveValue('244')
  await expect(p.locator('footer')).toContainText('68 条光线段')
})

test('commit focused edits before saving, undo, guard cancellation, reopen, and reject wrong mode', async ({
  page: p,
}) => {
  await label(p, '焦距').fill('361')
  const pending = p.waitForEvent('download')
  await label(p, '焦距').press('Control+s')
  const buffer = await readFile(await (await pending).path())
  expect(JSON.parse(buffer.toString()).scene.lenses[0].focalLength).toBe(361)
  await expect(p.locator('nav .dirty')).toHaveCount(0)
  await p.getByRole('switch').check()
  await ready(p)
  await expect(p.locator('footer')).toContainText('17 条光线段')
  await button(p, '新建空白场景').click()
  await button(p, '取消').click()
  await expect(p.getByRole('switch')).toBeChecked()
  await p.keyboard.press('Control+z')
  await expect(p.locator('nav .dirty')).toHaveCount(0)
  await open(p, buffer)
  await expect(p.locator('.toast')).toHaveText('已打开场景')
  await expect(p.getByRole('button', { name: /撤销/ })).toBeDisabled()
  await button(p, '静电场').click()
  await open(p, buffer)
  await expect(p.locator('.toast')).toContainText('对应')
  await expect(label(p, '电荷量')).toHaveValue('1')
  for (const [tab, mode] of [
    ['静电场', 'electrostatic'],
    ['静磁场', 'magnetostatic'],
  ]) {
    await button(p, tab).click()
    const data = await save(p)
    expect(JSON.parse(data.toString()).sceneType).toBe(mode)
    await open(p, data)
    await expect(p.locator('.toast')).toHaveText('已打开场景')
    await ready(p)
    await expect(p.locator('footer')).toContainText('2 个元件')
  }
})

test('two-click placement, drag coalescing, rotation, grouping and delete', async ({ page: p }) => {
  await button(p, '新建空白场景').click()
  const c = canvas(p)
  await button(p, '平面镜').click()
  await c.click({ position: { x: 300, y: 250 } })
  await p.keyboard.press('Escape')
  await expect(p.locator('footer')).toContainText('0 个元件')
  await button(p, '平面镜').click()
  await c.click({ position: { x: 300, y: 250 } })
  await c.click({ position: { x: 300, y: 450 } })
  await expect(label(p, '角度')).toHaveValue('90')
  const before = await label(p, 'X').inputValue()
  const box = (await c.boundingBox())!
  await p.mouse.move(box.x + 300, box.y + 350)
  await p.mouse.down()
  await p.mouse.move(box.x + 360, box.y + 350, { steps: 20 })
  await p.mouse.up()
  await expect(label(p, 'X')).not.toHaveValue(before)
  await p.keyboard.press('Control+z')
  await expect(label(p, 'X')).toHaveValue(before)
  const unit = Math.min(box.width / 900, box.height / 610)
  await p.mouse.move(box.x + 300 - 100 * unit, box.y + 350)
  await p.mouse.down()
  await p.mouse.move(box.x + 300, box.y + 350 - 100 * unit, { steps: 12 })
  await p.mouse.up()
  expect(Math.abs(+(await label(p, '角度').inputValue()))).toBeCloseTo(180, 0)
  await button(p, '点光源').click()
  await c.click({ position: { x: 115, y: 200 } })
  await c.click({ position: { x: 300, y: 350 }, modifiers: ['Shift'] })
  await button(p, '组合元件').click()
  await expect(p.getByRole('combobox', { name: '主元件' })).toBeVisible()
  await p.getByRole('combobox', { name: '主元件' }).selectOption({ label: '点光源 1' })
  const result = JSON.parse((await save(p)).toString())
  expect(result.scene.groups[0].primaryMemberId).toBe(result.scene.lightSources[0].id)
  await p.keyboard.press('Delete')
  await expect(p.locator('footer')).toContainText('0 个元件')
})

test('starts light and remembers an explicitly selected theme across reloads', async ({
  page: p,
}) => {
  const app = p.locator('.app')
  const themeColor = p.locator('meta[name="theme-color"]')
  await expect(app).toHaveCSS('color-scheme', 'light')
  await expect(themeColor).toHaveAttribute('content', '#ffffff')
  expect(await p.evaluate(() => localStorage.getItem('lightdraw.theme'))).toBeNull()
  await button(p, '深色主题').click()
  await p.reload()
  await ready(p)
  await expect(app).toHaveCSS('color-scheme', 'dark')
  await expect(themeColor).toHaveAttribute('content', '#151c28')
  await button(p, '浅色主题').click()
  await p.reload()
  await ready(p)
  await expect(app).toHaveCSS('color-scheme', 'light')
  await expect(themeColor).toHaveAttribute('content', '#ffffff')
})

test('language, mobile drawers and viewport controls', async ({ page: p }) => {
  await button(p, '放大').click()
  await expect(button(p, '恢复 100%')).toContainText('120%')
  await button(p, '网格').click()
  await expect(button(p, '网格')).toHaveAttribute('aria-pressed', 'false')
  await button(p, '使用英语').click()
  await expect(button(p, 'Optics')).toBeVisible()
  await p.setViewportSize({ width: 390, height: 844 })
  await expect(p.locator('.mobile-tools')).toBeVisible()
  await button(p, 'Elements').click()
  await button(p, 'Screen').click()
  await expect(p.locator('aside.left')).toHaveCount(0)
  await canvas(p).click({ position: { x: 280, y: 100 } })
  await canvas(p).click({ position: { x: 280, y: 280 } })
  await button(p, 'Properties').click()
  await expect(label(p, 'Length')).toBeVisible()
})

test('scale density and edit a legacy document without changing its semantics', async ({
  page: p,
}) => {
  await open(
    p,
    Buffer.from(
      JSON.stringify({
        dataVersion: 1,
        scene: { name: 'Legacy', mirrors: [], lightSources: [{ position: { x: 1, y: 2 } }] },
      }),
    ),
  )
  await expect(p.locator('.picker')).toHaveText('Legacy')
  await label(p, '密度数值').fill('1000')
  await label(p, '密度数值').press('Enter')
  await ready(p)
  await expect(p.locator('footer')).toContainText('1000 条光线段')
  const scene = JSON.parse((await save(p)).toString())
  expect(scene.dataVersion).toBe(14)
  expect(scene.scene.lightSources[0].position).toEqual({ x: 1, y: 2 })
  expect(scene.scene.lightSources[0].wavelengthNanometers).toBe(580)
})

test('guard inactive and pending edits, preserve the scene on cancelled open, and discard explicitly', async ({
  page: p,
}) => {
  const guard = () =>
    p.evaluate(() => {
      const event = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(event)
      return event.defaultPrevented
    })
  expect(await guard()).toBe(false)
  await label(p, '焦距').fill('420')
  expect(await guard()).toBe(true)
  await label(p, '焦距').press('Escape')
  expect(await guard()).toBe(false)
  await label(p, '焦距').fill('320')
  await button(p, '静电场').click()
  expect(await guard()).toBe(true)
  await button(p, '几何光学').click()
  await p.getByRole('button', { name: /打开场景/ }).click()
  await button(p, '取消').click()
  await expect(label(p, '焦距')).toHaveValue('320')
  await button(p, '示例场景').click()
  await button(p, '分光与反射').click()
  await button(p, '不保存').click()
  await expect(p.locator('.picker')).toHaveText('分光与反射')
  expect(await guard()).toBe(false)
})

test('edits a loaded simulation offline and exports only the scene', async ({ page: p }) => {
  await expect(p.locator('canvas[aria-hidden]')).toHaveCount(1)
  await p.context().setOffline(true)
  await label(p, '焦距').fill('125')
  await label(p, '焦距').press('Enter')
  await ready(p)
  const data = JSON.parse((await save(p)).toString())
  expect(data.scene.lenses[0].focalLength).toBe(125)
  expect(data.scene.view).toBeUndefined()
  expect(data.scene.selection).toBeUndefined()
})

test('a continuous dispersion adjustment is one edit and language keeps custom names', async ({
  page: p,
}) => {
  const slider = label(p, '色散等级')
  const box = (await slider.boundingBox())!
  await p.mouse.move(box.x + box.width * 0.6, box.y + box.height / 2)
  await p.mouse.down()
  await p.mouse.move(box.x + box.width - 2, box.y + box.height / 2, { steps: 12 })
  await p.mouse.up()
  await expect(slider).toHaveValue('10')
  await p.keyboard.press('Control+z')
  await expect(slider).toHaveValue('6')
  await expect(p.locator('nav .dirty')).toHaveCount(0)
  await label(p, '名称').fill('Demo lens')
  await label(p, '名称').press('Enter')
  await button(p, '使用英语').click()
  await expect(label(p, 'Name')).toHaveValue('Demo lens')
  await expect(p.locator('.picker')).toHaveText('Lens dispersion')
  const download = p.waitForEvent('download')
  await p.getByRole('button', { name: /Save scene/ }).click()
  const data = JSON.parse((await readFile(await (await download).path())).toString())
  expect(data.scene.lenses[0].name).toBe('Demo lens')
  expect(data.scene.lightSources[0].name).toBe('Color beam 1')
})

test('glass examples update the trace and preserve new optics on disk', async ({ page: p }) => {
  await button(p, '示例场景').click()
  await button(p, '三棱镜色散').click()
  await ready(p)
  await expect(p.locator('footer')).toContainText('119 条光线段')
  await expect(p.locator('aside.right')).toContainText('41.81°')
  await p.getByRole('combobox', { name: '色散模式' }).selectOption('none')
  await ready(p)
  await expect(p.locator('footer')).toContainText('51 条光线段')
  await label(p, '折射率').fill('1.33')
  await label(p, '折射率').press('Enter')
  await expect(p.locator('aside.right')).toContainText('48.75°')
  const file = await save(p)
  expect(JSON.parse(file.toString()).dataVersion).toBe(15)
  await button(p, '示例场景').click()
  await button(p, '玻璃砖全反射').click()
  await ready(p)
  await expect(label(p, '厚度')).toHaveValue('160')
  await expect(p.locator('footer')).toContainText('68 条光线段')
  await open(p, file)
  await expect(p.locator('.picker')).toHaveText('三棱镜色散')
  await button(p, '场景').click()
  await button(p, '三棱镜 1').dblclick()
  await expect(label(p, '折射率')).toHaveValue('1.33')
  await expect(p.getByRole('combobox', { name: '色散模式' })).toHaveValue('none')
})

test('places optical tools and edits a splitter on a narrow canvas', async ({ page: p }) => {
  await button(p, '新建空白场景').click()
  await button(p, '深色主题').click()
  await button(p, '使用英语').click()
  await p.setViewportSize({ width: 390, height: 844 })
  for (const [tool, field] of [
    ['Prism', 'Circumradius'],
    ['Glass disk', 'Radius'],
    ['Glass slab', 'Thickness'],
    ['Disk stop', 'Radius'],
    ['Transmission grating', 'Grooves'],
    ['Beam splitter', 'Transmission'],
  ]) {
    await button(p, 'Elements').click()
    await button(p, tool).click()
    await canvas(p).click({ position: { x: 130, y: 260 } })
    await canvas(p).click({ position: { x: 200, y: 210 } })
    await button(p, 'Properties').click()
    await expect(label(p, field)).toBeVisible()
    if (tool === 'Beam splitter') {
      await label(p, field).fill('85')
      await label(p, field).press('Enter')
      await expect(p.locator('aside.right')).toContainText('15%')
      await p.keyboard.press('Control+z')
      await expect(label(p, field)).toHaveValue('50')
    }
    await button(p, 'Close properties').click()
  }
})
