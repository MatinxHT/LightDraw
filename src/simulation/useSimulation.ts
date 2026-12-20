// SPDX-License-Identifier: GPL-3.0-only

import { useEffect, useRef, useState } from 'react'
import { pack, type RequestData, type Result } from './engine'
import type { Item, Mode } from '../scene/model'

// One job in flight and at most one waiting. Pointer events can arrive faster
// than an integration completes. Skip intermediate positions in that case.
export function useSimulation(mode: Mode, items: Item[], density: number) {
  const enqueue = useRef<(request: RequestData) => void>(() => {})
  const [done, setDone] = useState<RequestData & Result>()
  useEffect(() => {
    const worker = new Worker(new URL('./simulation.worker.ts', import.meta.url), {
      type: 'module',
    })
    let running: RequestData | undefined
    let next: RequestData | undefined
    let previous: Item[] | undefined
    function send(request: RequestData) {
      running = request
      const packed = pack(request, previous)
      const buffers = [packed.rows.buffer]
      if (packed.indices) buffers.push(packed.indices.buffer)
      worker.postMessage(packed, buffers)
    }
    enqueue.current = (request) => {
      if (running) next = request
      else send(request)
    }
    worker.onmessage = ({ data }: MessageEvent<Result>) => {
      previous = data.error ? undefined : running?.items
      if (running) setDone({ ...running, ...data })
      running = undefined
      if (next) {
        send(next)
        next = undefined
      }
    }
    worker.onerror = () => {
      previous = undefined
      if (running)
        setDone({ ...(next ?? running), error: 'failed', data: new Float64Array(), elapsed: 0 })
      running = undefined
      next = undefined
    }
    return () => worker.terminate()
  }, [])
  useEffect(() => {
    if (mode === 'gravitational' || mode === 'circuit') return
    enqueue.current({ mode, items, density })
  }, [mode, items, density])
  if (mode === 'gravitational' || mode === 'circuit') {
    return {
      result: { mode, items, density, data: new Float64Array(), elapsed: 0 },
      pending: false,
    }
  }
  const pending = done?.items !== items || done.mode !== mode || done.density !== density
  return { result: done?.mode === mode ? done : undefined, pending }
}
