// SPDX-License-Identifier: GPL-3.0-only

import url from '../../engine/target/wasm32-unknown-unknown/release/lightdraw.wasm?url'
import { compute, isCapped, type Packed, type Result } from './engine'

async function load() {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`WASM HTTP ${response.status}`)
  return (await WebAssembly.instantiate(await response.arrayBuffer())).instance
}
let kernel: Promise<WebAssembly.Instance> | undefined
self.onmessage = async ({ data: request }: MessageEvent<Packed>) => {
  let result: Result
  try {
    const wasm = await (kernel ??= load())
    const start = performance.now()
    const data = compute(wasm, request)
    result = Number.isNaN(data[0])
      ? { error: 'large', data: new Float64Array(), elapsed: 0 }
      : { data, capped: isCapped(wasm), elapsed: performance.now() - start }
  } catch (error) {
    console.error(error)
    kernel = undefined
    result = { error: 'failed', data: new Float64Array(), elapsed: 0 }
  }
  self.postMessage(result, { transfer: [result.data.buffer] })
}
