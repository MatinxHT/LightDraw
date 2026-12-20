// SPDX-License-Identifier: GPL-3.0-only

import { useEffect, useRef } from 'react'
import { Activity, X } from 'lucide-react'
import { displayName, type T } from '../i18n/catalog'
import type { Item } from '../scene/model'
import {
  formatCurrent,
  formatVoltage,
  type ComponentReading,
  type WaveSample,
} from '../simulation/circuit'
import { Button } from './Controls'

type Props = {
  item: Item | undefined
  samples: WaveSample[]
  reading: ComponentReading | undefined
  dark: boolean
  t: T
  onClose: () => void
}

export function CircuitScope({ item, samples, reading, dark, t, onClose }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const el = canvasRef.current
    if (!el) return
    const w = 310
    const h = 112
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    if (el.width !== w * dpr || el.height !== h * dpr) {
      el.width = w * dpr
      el.height = h * dpr
    }
    const c = el.getContext('2d')!
    c.setTransform(dpr, 0, 0, dpr, 0, 0)
    c.clearRect(0, 0, w, h)

    // Background & grid
    c.fillStyle = dark ? '#0c131f' : '#f7faff'
    c.fillRect(0, 0, w, h)
    c.strokeStyle = dark ? '#1f2c3f' : '#e1e9f4'
    c.lineWidth = 1
    c.beginPath()
    for (let x = 1; x < 6; x++) {
      const gx = Math.round((w / 6) * x) + 0.5
      c.moveTo(gx, 0)
      c.lineTo(gx, h)
    }
    for (let y = 1; y < 4; y++) {
      const gy = Math.round((h / 4) * y) + 0.5
      c.moveTo(0, gy)
      c.lineTo(w, gy)
    }
    c.stroke()

    // Zero baseline
    const midY = Math.round(h / 2) + 0.5
    c.strokeStyle = dark ? '#344761' : '#c6d3e5'
    c.beginPath()
    c.moveTo(0, midY)
    c.lineTo(w, midY)
    c.stroke()

    if (samples.length < 2) return

    let maxV = 0.5
    let maxI = 0.005
    for (const s of samples) {
      maxV = Math.max(maxV, Math.abs(s.v) * 1.18)
      maxI = Math.max(maxI, Math.abs(s.i) * 1.18)
    }
    const t0 = samples[0].t
    const span = Math.max(1e-6, samples[samples.length - 1].t - t0)
    const padX = 6
    const usableW = w - padX * 2
    const amp = h * 0.42

    // Plot Voltage U(t) in cyan
    c.strokeStyle = dark ? '#68cff9' : '#0284c7'
    c.lineWidth = 1.8
    c.beginPath()
    samples.forEach((s, idx) => {
      const x = padX + ((s.t - t0) / span) * usableW
      const y = midY - (s.v / maxV) * amp
      if (idx === 0) c.moveTo(x, y)
      else c.lineTo(x, y)
    })
    c.stroke()

    // Plot Current I(t) in gold
    c.strokeStyle = dark ? '#ffcc55' : '#d97706'
    c.lineWidth = 1.6
    c.beginPath()
    samples.forEach((s, idx) => {
      const x = padX + ((s.t - t0) / span) * usableW
      const y = midY - (s.i / maxI) * amp
      if (idx === 0) c.moveTo(x, y)
      else c.lineTo(x, y)
    })
    c.stroke()
  }, [samples, dark])

  return (
    <div className="circuit-scope" role="region" aria-label={t('实时示波器', 'Oscilloscope')}>
      <div className="scope-head">
        <Activity />
        <strong>
          {item ? displayName(item, t) : t('示波器 (请选择元件)', 'Oscilloscope (select a part)')}
        </strong>
        <Button label={t('关闭示波器', 'Close oscilloscope')} onClick={onClose}>
          <X />
        </Button>
      </div>
      <canvas ref={canvasRef} className="scope-canvas" />
      <div className="scope-legend">
        <span className="scope-v">
          <i />U {reading ? formatVoltage(reading.voltage) : '—'}
        </span>
        <span className="scope-i">
          <i />I {reading ? formatCurrent(reading.current) : '—'}
        </span>
      </div>
    </div>
  )
}
