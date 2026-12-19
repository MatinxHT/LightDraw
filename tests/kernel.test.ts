// SPDX-License-Identifier: GPL-3.0-only

import { readFile } from 'node:fs/promises'
import { expect, it } from 'vitest'
import { example } from '../src/scene/examples'
import { zh } from '../src/i18n/catalog'
import { compute } from '../src/simulation/engine'
import { makeItem, point, toolItem } from '../src/scene/model'

// Run the browser's real typed-array bridge against the release WASM artifact.
// Reuse one instance to exercise reallocation and copying across simulations.
const url = new URL(
  '../engine/target/wasm32-unknown-unknown/release/lightdraw.wasm',
  import.meta.url,
)
const { instance } = await WebAssembly.instantiate(await readFile(url))

it('focuses a composite beam at three wavelength-dependent distances', () => {
  const beam = toolItem('whiteBeam', point(-100, 50), point(-100, 10))
  const lens = makeItem('convexLens', point(0, -120), point(0, 120))
  lens.dispersion = 'normal'
  const data = compute(instance, { mode: 'optical', items: [beam, lens], density: 1 })
  expect(data).toHaveLength(4 * 6)
  expect([...data.slice(0, 6)]).toEqual([-100, 30, 0, 30, 580, 1])
  for (const [i, focus] of [225, 300, 375].entries()) {
    const [x1, y1, x2, y2, wavelength] = data.subarray((i + 1) * 6)
    expect(wavelength).toBe([450, 550, 650][i])
    expect(x1 - (y1 * (x2 - x1)) / (y2 - y1)).toBeCloseTo(focus, 6)
  }
})

it('orients electric field lines from positive to negative and preserves earlier results', () => {
  const source = makeItem('charge', point(-100, 0))
  const sink = makeItem('charge', point(100, 0))
  sink.charge = -1
  const data = compute(instance, { mode: 'electromagnetic', items: [source, sink], density: 24 })
  const electricLen = data[0]
  expect(electricLen).toBe(data.length - 1)
  const electric = data.subarray(1, 1 + electricLen)
  const last = 2 * electric[0] - 1
  expect([...electric.slice(1, 3)]).toEqual([-100, 0])
  expect([...electric.slice(last, last + 2)]).toEqual([100, 0])
  const copy = data.slice()
  compute(instance, { mode: 'electromagnetic', items: [source], density: 96 })
  expect(data).toEqual(copy)
})

it('packs signed Bz samples, follows the right-hand rule, and combines electric and magnetic fields', () => {
  const wire = makeItem('wire', point(-100, 0), point(100, 0))
  wire.current = -2
  const rawSamples = compute(instance, { mode: 'electromagnetic', items: [wire], density: 24 })
  expect(rawSamples[0]).toBe(0)
  const samples = rawSamples.subarray(1)
  expect(samples.length).toBeGreaterThan(0)
  for (let i = 0; i < samples.length; i += 4) {
    const [tag, , y, field] = samples.subarray(i)
    expect(tag).toBe(0)
    expect(field * y).toBeLessThan(0)
  }
  const vertical = makeItem('verticalWire', point(0, 0))
  const rawPath = compute(instance, { mode: 'electromagnetic', items: [vertical], density: 24 })
  expect(rawPath[0]).toBe(0)
  const path = rawPath.subarray(1)
  const [count, x1, y1, x2, y2] = path
  expect(x1 * y2 - y1 * x2).toBeGreaterThan(0)
  expect([path[2 * count - 1], path[2 * count]]).toEqual([x1, y1])

  const charge = makeItem('charge', point(-100, 0))
  const combined = compute(instance, {
    mode: 'electromagnetic',
    items: [charge, vertical],
    density: 24,
  })
  expect(combined[0]).toBeGreaterThan(0)
  expect(1 + combined[0]).toBeLessThan(combined.length)
})

it('distinguishes a scene over the solver limit from an empty scene', () => {
  const items = Array(257).fill(makeItem('plate', point(0, 0), point(0, 100)))
  const config = { mode: 'electromagnetic' as const, density: 24 }
  expect(compute(instance, { ...config, items })).toEqual(new Float64Array([Number.NaN]))
  expect(compute(instance, { ...config, items: [] })).toHaveLength(0)
})

it('updates only moved items, then reuses Wasm memory for density changes', async () => {
  const { pack } = await import('../src/simulation/engine')
  const items = [
    toolItem('beam', point(-150, 100), point(-150, -100)),
    makeItem('convexLens', point(0, -180), point(0, 180)),
    makeItem('screen', point(300, -180), point(300, 180)),
  ]
  const scene = { mode: 'optical' as const, items, density: 10 }
  const before = compute(instance, scene)
  const moved = {
    ...scene,
    items: items.map((item, k) => (k === 1 ? { ...item, focal: 200 } : item)),
  }
  const packet = pack(moved, items)
  expect(packet.indices).toEqual(new Uint32Array([1]))
  expect(packet.rows.length).toBe(20)
  const after = compute(instance, packet)
  expect(after).not.toEqual(before)
  expect(after).toEqual(compute(instance, moved))
  const dense = { ...moved, density: 100 }
  const delta = pack(dense, moved.items)
  expect(delta.rows.length).toBe(0)
  expect(compute(instance, delta)).toEqual(compute(instance, dense))
})

it('signals the optical segment limit and clears the flag on a subsequent trace', async () => {
  const { isCapped } = await import('../src/simulation/engine')
  const source = makeItem('pointSource', point(0, 0))
  const request = { mode: 'optical' as const, items: Array(101).fill(source), density: 1000 }
  const data = compute(instance, request)
  expect(data.length).toBe(600000)
  expect(isCapped(instance)).toBe(true)
  compute(instance, { ...request, items: [source] })
  expect(isCapped(instance)).toBe(false)
})

it('transmits diffraction orders and scales splitter branches without tracing zero power', () => {
  const beam = makeItem('beam', point(-100, 10), point(-100, -10))
  const splitter = makeItem('splitter', point(0, -20), point(0, 20))
  const trace = (item: typeof beam) =>
    compute(instance, { mode: 'optical', items: [beam, item], density: 1 })
  const split = trace({ ...splitter, transmission: 0.8 })
  expect(split[11]).toBeCloseTo(0.2)
  expect(split[17]).toBeCloseTo(0.8)
  for (const transmission of [0, 1]) {
    const data = trace({ ...splitter, transmission })
    expect(data).toHaveLength(12)
    expect(Math.sign(data[8])).toBe(transmission ? 1 : -1)
    expect(data[11]).toBe(1)
  }
  const grating = makeItem('transmissionGrating', splitter.a, splitter.b)
  const orders = trace({ ...grating, grooves: 1000 })
  expect(orders).toHaveLength(24)
  for (const start of [6, 12, 18]) expect(orders[start + 2]).toBeGreaterThan(0)
  expect(orders[9]).toBeCloseTo(0)
  expect(orders[15] / 2400).toBeCloseTo(-0.58)
  expect(orders[21] / 2400).toBeCloseTo(0.58)
})

it('traces the glass examples and respects thickness, material and disk radius across Wasm', () => {
  const trace = (items: ReturnType<typeof makeItem>[]) =>
    compute(instance, { mode: 'optical', items, density: 1 })
  const prism = trace(example('optical', 1, zh).items)
  expect(prism).toHaveLength(42)
  expect(prism[27]).toBeGreaterThan(prism[33])
  expect(prism[33]).toBeGreaterThan(prism[39])
  const [source, slab] = example('optical', 2, zh).items
  const trapped = trace([source, slab])
  expect(trapped).toHaveLength(24)
  expect(trapped[3]).toBeCloseTo(-80)
  expect(trapped[9]).toBeCloseTo(80)
  expect(trace([source, { ...slab, refractiveIndex: 1.05 }])).toHaveLength(12)
  const [beam, disk] = example('optical', 3, zh).items
  expect(trace([beam, disk])).toHaveLength(18)
  const stop = makeItem('circleBlocker', point(0, 0), point(44, 0))
  expect(trace([beam, stop])[2]).toBeCloseTo(-44)
})
