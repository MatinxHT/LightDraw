// SPDX-License-Identifier: GPL-3.0-only

// Run against a production build. The mouse events, Worker, WASM and canvas
// all run in Chromium. No network access other than the local preview.
import { chromium } from '@playwright/test'
import { preview } from 'vite'
const server = await preview({ preview: { host: '127.0.0.1', port: 4188, strictPort: true } })
let browser
try {
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.on('pageerror', (err) => console.error(err))
  await page.goto('http://127.0.0.1:4188')
  const canvas = page.locator('canvas[data-ready]')
  async function measure(name, x, y) {
    await page.locator('canvas[data-ready=true]').waitFor()
    await page.waitForTimeout(250)
    const base = page.locator('canvas[aria-hidden]')
    await base.evaluate((el) => {
      const ctx = el.getContext('2d')
      const fill = ctx.fillRect.bind(ctx)
      el.dataset.paints = '0'
      ctx.fillRect = (x, y, w, h) => {
        if (w === el.clientWidth && h === el.clientHeight)
          el.dataset.paints = String(+el.dataset.paints + 1)
        return fill(x, y, w, h)
      }
    })
    const sample = await canvas.evaluate(
      async (el, { x, y }) => {
        const rect = el.getBoundingClientRect()
        const unit = Math.min(rect.width / 900, rect.height / 610)
        const send = (type, dx) =>
          el.dispatchEvent(
            new PointerEvent(type, {
              bubbles: true,
              pointerId: 1,
              isPrimary: true,
              button: 0,
              buttons: type === 'pointerup' ? 0 : 1,
              clientX: rect.left + rect.width / 2 + (x + dx) * unit,
              clientY: rect.top + rect.height / 2 + y * unit,
            }),
          )
        // Synthetic input has no native pointer capture. Keep moves on canvas.
        el.setPointerCapture = () => {}
        const raf = () => new Promise((resolve) => requestAnimationFrame(resolve))
        const frames = [],
          events = []
        let last = await raf()
        send('pointerdown', 0)
        for (let i = 0; i < 100; i++) {
          const now = await raf()
          if (i >= 10) frames.push(now - last)
          last = now
          const start = performance.now()
          send('pointermove', i + 1)
          if (i >= 10) events.push(performance.now() - start)
        }
        const end = performance.now()
        send('pointerup', 100)
        await raf()
        while (el.dataset.ready !== 'true' && performance.now() - end < 5000) await raf()
        function pct(a, n) {
          return +a.sort((a, b) => a - b)[Math.floor(a.length * n)].toFixed(2)
        }
        return {
          medianFrame: pct(frames, 0.5),
          p95Frame: pct(frames, 0.95),
          p95Event: pct(events, 0.95),
          framesOver50ms: frames.filter((t) => t > 50).length,
          settleMs: Math.round(performance.now() - end),
        }
      },
      { x, y },
    )
    if (!(await page.locator('nav [aria-pressed=true] .dirty').count()))
      throw new Error('Pointer did not move an element')
    const draws = +(await base.getAttribute('data-paints'))
    if (!draws) throw new Error('No simulation results were drawn')
    console.log(name, JSON.stringify({ ...sample, simulationPaints: draws }))
  }
  await measure('17 rays', -105, 0)
  await page.reload()
  await page.getByLabel('密度数值').fill('1000')
  await page.getByLabel('密度数值').press('Enter')
  await measure('1000 rays', -105, 0)
  await page.reload()
  const load = async (doc, density) => {
    const file = page.locator('input[type=file]')
    await file.setInputFiles({
      name: 'bench.lightdraw.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(doc)),
    })
    await page.getByText('Benchmark', { exact: true }).waitFor()
    await page.getByLabel('密度数值').fill(String(density))
    await page.getByLabel('密度数值').press('Enter')
  }
  const lenses = Array.from({ length: 1000 }, (_, i) => {
    const x = Math.floor(i / 100) * 40,
      y = ((i % 100) - 50) * 5
    return {
      start: { x, y },
      end: { x, y: y + 5 },
      focalLength: 300,
      kind: ((i / 100) | 0) % 2 ? 'concave' : 'convex',
    }
  })
  await load(
    {
      dataVersion: 14,
      scene: {
        name: 'Benchmark',
        mirrors: [],
        lenses,
        lightSources: [
          {
            position: { x: -355, y: 122 },
            end: { x: -355, y: -122 },
            kind: 'parallelLine',
            spectrum: 'composite',
          },
        ],
      },
    },
    1000,
  )
  await measure('1000 rays × 1000 lenses', -355, 0)
  await page.getByText('静电场', { exact: true }).click()
  await measure('dipole', -150, 0)
  await page.getByText('静磁场', { exact: true }).click()
  await measure('opposing currents', -130, 0)
  await page.reload()
  await page.getByText('静磁场', { exact: true }).click()
  const verticalLoops = Array.from({ length: 8 }, (_, i) => ({
    center: { x: 0, y: (i - 3.5) * 60 },
    radius: 150,
    currentAmperes: 1,
  }))
  await load(
    {
      dataVersion: 1,
      sceneType: 'magnetostatic',
      scene: { name: 'Benchmark', conductors: [], verticalLoops },
    },
    48,
  )
  await measure('8 vertical loops', 0, -30)
} finally {
  await browser?.close()
  await server.close()
}
