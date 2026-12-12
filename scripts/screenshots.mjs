// SPDX-License-Identifier: GPL-3.0-only

import { mkdir } from 'node:fs/promises'
import { chromium } from '@playwright/test'
import { preview } from 'vite'

const scenes = [
  ['optics', '几何光学', 'Optics'],
  ['electric', '静电场', 'Electrostatics'],
  ['magnetic', '静磁场', 'Magnetostatics'],
]

await mkdir('assets/web', { recursive: true })
const server = await preview({ preview: { host: '127.0.0.1', port: 4188, strictPort: true } })
let browser
try {
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL })
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    colorScheme: 'light',
  })
  await page.goto('http://127.0.0.1:4188')
  await page.locator('.app.light').waitFor()
  for (const english of [false, true]) {
    if (english) await page.getByRole('button', { name: '使用英语', exact: true }).click()
    for (const [name, zh, en] of scenes) {
      const tab = page
        .getByRole('navigation')
        .getByRole('button', { name: english ? en : zh, exact: true })
      await tab.click()
      await page.mouse.move(1, 1)
      await page.locator('canvas[data-ready=true]').waitFor()
      await page.evaluate(() => document.fonts.ready)
      const path = 'assets/web/' + name + (english ? '.en.png' : '.png')
      await page.screenshot({ path, animations: 'disabled' })
      console.log(path)
    }
  }
} finally {
  await browser?.close()
  await server.close()
}
