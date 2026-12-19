// SPDX-License-Identifier: GPL-3.0-only

import { isGlass, kinds, modes, type Item, type Mode } from '../scene/model'

export type RequestData = { mode: Mode; items: Item[]; density: number }
export type Result = {
  data: Float64Array
  elapsed: number
  capped?: boolean
  error?: 'large' | 'failed'
}
export type Packed = {
  mode: Mode
  density: number
  count: number
  rows: Float64Array
  indices?: Uint32Array
}

type Kernel = {
  memory: WebAssembly.Memory
  prepare: (count: number) => number
  simulate: (mode: number, density: number) => number
  output: () => number
  capped: () => number
}
const stride = 20
const kindId = new Map(kinds.map((k, i) => [k, i]))
const dispersionId = { none: 0, normal: 1, anomalous: 2 }

function encode(data: Float64Array, offset: number, i: Item) {
  data.set(
    [
      kindId.get(i.kind)!,
      i.a.x,
      i.a.y,
      i.b.x,
      i.b.y,
      +i.composite,
      +i.hidden,
      dispersionId[i.dispersion],
      i.level,
      i.angle,
      i.spread,
      i.wavelength,
      i.opening,
      i.grooves,
      i.focal,
      i.arc,
      // Keep the 20-value stride. Slots 16–18 depend on element kind.
      isGlass(i.kind) ? i.refractiveIndex : i.charge,
      i.kind === 'slab' ? i.thickness : i.potential,
      i.kind === 'splitter' ? i.transmission : i.current,
      i.radius,
    ],
    offset,
  )
}

// Items are immutable. For dragging one element we usually transfer just one
// row, regardless of the number of optical surfaces in the document.
export function pack({ mode, items, density }: RequestData, previous?: Item[]): Packed {
  const count = items.length
  if (previous && previous.length === count) {
    const changed: number[] = []
    if (previous !== items)
      for (let j = 0; j < count; j++) if (items[j] !== previous[j]) changed.push(j)
    if (changed.length * 2 < count) {
      const rows = new Float64Array(changed.length * stride)
      changed.forEach((id, j) => encode(rows, j * stride, items[id]))
      return { mode, density, count, rows, indices: new Uint32Array(changed) }
    }
  }
  const rows = new Float64Array(count * stride)
  items.forEach((item, j) => encode(rows, j * stride, item))
  return { mode, density, count, rows }
}

// The Rust crate owns the memory. Any allocating call may replace its ArrayBuffer.
// prepare() retains previous rows when the input length is unchanged.
export function compute(
  instance: WebAssembly.Instance,
  request: Packed | RequestData,
): Float64Array {
  const { mode, density, count, rows, indices } = 'items' in request ? pack(request) : request
  if (count > 100_000) return new Float64Array([NaN])
  const wasm = instance.exports as unknown as Kernel
  const ptr = wasm.prepare(count)
  const input = new Float64Array(wasm.memory.buffer, ptr, count * stride)
  if (indices) {
    indices.forEach((id, j) => input.set(rows.subarray(j * stride, (j + 1) * stride), id * stride))
  } else input.set(rows)
  const length = wasm.simulate(modes.indexOf(mode), density)
  const output = wasm.output()
  return new Float64Array(wasm.memory.buffer, output, length).slice()
}

export function isCapped(instance: WebAssembly.Instance) {
  return Boolean((instance.exports as unknown as Kernel).capped())
}
