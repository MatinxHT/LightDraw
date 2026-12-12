// SPDX-License-Identifier: GPL-3.0-only

// npm run wasm && node scripts/bench-engine.mjs [--runs 25] [--warmup 5] [--filter magnet]
// Measures simulate() only. No worker startup, canvas rendering, or JS buffer copies.
import { readFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'

const { values } = parseArgs({
  options: {
    wasm: { type: 'string' },
    runs: { type: 'string', default: '25' },
    warmup: { type: 'string', default: '5' },
    filter: { type: 'string', default: '' },
  },
})
const runs = Number(values.runs)
const warmup = Number(values.warmup)
if (![runs, warmup].every((n) => Number.isSafeInteger(n) && n > 0)) {
  throw new Error('--runs and --warmup must be positive integers')
}

const path =
  values.wasm ??
  new URL('../engine/target/wasm32-unknown-unknown/release/lightdraw.wasm', import.meta.url)
const bytes = await readFile(path)
const { instance } = await WebAssembly.instantiate(bytes)
const wasm = instance.exports

// Same field order as src/simulation/engine.ts. The default cases use the geometry of the
// built-in examples. Keep this script runnable with Node alone, without Vite.
const kinds = {
  beam: 1,
  screen: 6,
  convexLens: 10,
  concaveLens: 11,
  charge: 12,
  plate: 13,
  verticalWire: 15,
  loop: 16,
  verticalLoop: 17,
}
function item(kind, x, y, options = {}) {
  const {
    endY = y,
    composite = 0,
    dispersion = 0,
    level = 5,
    focal = 300,
    charge = 1,
    potential = 0,
    current = 1,
    radius = 80,
  } = options
  return [
    kinds[kind],
    x,
    y,
    x,
    endY,
    composite,
    0,
    dispersion,
    level,
    0,
    0,
    composite ? 550 : 580,
    0,
    600,
    focal,
    180,
    charge,
    potential,
    current,
    radius,
  ]
}
const beam = item('beam', -355, 122, { endY: -122, composite: 1 })
const lens = item('convexLens', -105, 172, { endY: -172, focal: 280, dispersion: 1, level: 6 })
const screen = item('screen', 355, 214, { endY: -214 })
const plates = [
  item('plate', -115, 195, { endY: -195, potential: 100 }),
  item('plate', 115, 195, { endY: -195, potential: -100 }),
]
// Ten columns of 100 lens segments. Every ray encounters multiple surfaces.
const lensArray = Array.from({ length: 1000 }, (_, i) => {
  const column = Math.floor(i / 100)
  const y = ((i % 100) - 50) * 5
  return item(column % 2 ? 'concaveLens' : 'convexLens', column * 40, y, { endY: y + 5 })
})
const stack = Array.from({ length: 8 }, (_, i) =>
  item('plate', (i - 3.5) * 100, 400, { endY: -400, potential: i % 2 ? 100 : -100 }),
)
const coils = Array.from({ length: 8 }, (_, i) =>
  item('verticalLoop', 0, (i - 3.5) * 60, { radius: 150 }),
)
const cases = [
  ['optics / dispersion', 0, 17, [beam, lens, screen]],
  ['optics / 1000 rays × 1000 lenses', 0, 1000, [beam, ...lensArray]],
  ['electric / dipole', 1, 24, [item('charge', -150, 0), item('charge', 150, 0, { charge: -1 })]],
  ['electric / capacitor', 1, 24, plates],
  ['electric / capacitor dense', 1, 96, plates],
  ['electric / 256 panels', 1, 96, stack],
  [
    'magnet / opposing wires',
    2,
    16,
    [item('verticalWire', -130, 0), item('verticalWire', 130, 0, { current: -1 })],
  ],
  ['magnet / planar loop', 2, 16, [item('loop', 0, 0, { radius: 155 })]],
  ['magnet / vertical loop', 2, 16, [item('verticalLoop', 0, 0, { radius: 150 })]],
  ['magnet / eight vertical loops', 2, 48, coils],
]

function benchmark([scene, mode, density, items]) {
  const ptr = wasm.prepare(items.length)
  new Float64Array(wasm.memory.buffer, ptr, items.length * 20).set(items.flat())
  const times = []
  let expected
  for (let i = -warmup; i < runs; i++) {
    const start = performance.now()
    const length = wasm.simulate(mode, density)
    const elapsed = performance.now() - start
    if (i >= 0) times.push(elapsed)
    const data = new Float64Array(wasm.memory.buffer, wasm.output(), length)
    const buffer = Buffer.from(data.buffer, data.byteOffset, data.byteLength)
    if (!expected) {
      if (!length || !data.every(Number.isFinite)) throw new Error(`Invalid result for ${scene}`)
      expected = Buffer.from(buffer)
    } else if (!expected.equals(buffer)) {
      throw new Error(`Non-deterministic result for ${scene}`)
    }
  }
  times.sort((a, b) => a - b)
  const middle = Math.floor(runs / 2)
  const median = (times[middle] + times[Math.floor((runs - 1) / 2)]) / 2
  return {
    scene,
    density,
    'median ms': median.toFixed(3),
    'p95 ms': times[Math.ceil(runs * 0.95) - 1].toFixed(3),
    'output bytes': expected.byteLength,
  }
}

const selected = cases.filter(([scene]) => scene.includes(values.filter))
if (!selected.length) throw new Error('No benchmark matches --filter')
console.log(
  `Node ${process.version} ${process.platform}/${process.arch} · ${bytes.length} B WASM · ${warmup} warmup + ${runs} measured calls per scene`,
)
console.table(selected.map(benchmark))
