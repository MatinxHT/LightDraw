// SPDX-License-Identifier: GPL-3.0-only

import { displayName, type T } from '../i18n/catalog'
import {
  CIRCUIT_GRID,
  distance,
  isCircuitComponent,
  isCircuitWire,
  point,
  rad,
  type Item,
  type Point,
  type Scene,
} from '../scene/model'
import {
  componentPins,
  formatCurrent,
  formatResistance,
  formatVoltage,
  rotateLocalPoint,
  thermistorResistance,
  wirePolyline,
  type ComponentReading,
  type JunctionNode,
  type PinInfo,
  type WireCrossing,
  type WireReading,
} from '../simulation/circuit'
import type { Projection } from './geometry'

export type CircuitVisual = {
  readings: Map<string, ComponentReading>
  wireReadings: Map<string, WireReading>
  junctions: Point[]
  junctionNodes?: JunctionNode[]
  wireCrossings?: WireCrossing[]
  flowOffset: number
  showFlow: boolean
  hasAc: boolean
  hoverPin?: { itemId: string; pin: PinInfo }
  hoverJunctionKey?: string
  selectedJunctionKey?: string
  wireDraft?: { points: Point[]; targetPin?: PinInfo }
  componentGhost?: Item
}

type Context = CanvasRenderingContext2D

export function rheostatWiperWorld(item: Item): Point {
  const w = Math.max(0, Math.min(1, item.circuit?.wiper ?? 0.5))
  const localX = -22 + w * 44
  const rotated = rotateLocalPoint(point(localX, -22), item.angle)
  return point(item.a.x + rotated.x, item.a.y + rotated.y)
}

function roundRectPath(c: Context, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath()
  c.roundRect(x, y, w, h, r)
}

function drawBadge(
  c: Context,
  sx: number,
  sy: number,
  text: string,
  dark: boolean,
  accent?: string,
  danger = false,
  align: 'center' | 'left' = 'center',
) {
  c.save()
  c.font = '600 10.5px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace'
  const w = c.measureText(text).width + 10
  const h = 18
  const bx = align === 'left' ? sx : sx - w / 2
  roundRectPath(c, bx, sy - h / 2, w, h, 5)
  c.fillStyle = danger
    ? dark
      ? 'rgba(130, 24, 34, 0.92)'
      : 'rgba(255, 230, 232, 0.96)'
    : dark
      ? 'rgba(15, 23, 36, 0.88)'
      : 'rgba(255, 255, 255, 0.94)'
  c.fill()
  c.lineWidth = 1
  c.strokeStyle = danger
    ? '#ff6172'
    : accent
      ? accent + (dark ? '88' : '77')
      : dark
        ? '#334257'
        : '#d3dce8'
  c.stroke()
  c.fillStyle = danger ? (dark ? '#ff9ea7' : '#c81e30') : (accent ?? (dark ? '#e4edf9' : '#182b44'))
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillText(text, bx + w / 2, sy + 0.5)
  c.restore()
}

export function drawCircuitGridOverlay(c: Context, view: Projection, dark: boolean) {
  const spacing = CIRCUIT_GRID * view.unit
  if (spacing < 8) return
  const first = (offset: number) => offset - Math.floor(offset / spacing) * spacing
  c.save()
  c.fillStyle = dark ? 'rgba(125, 155, 195, 0.19)' : 'rgba(60, 90, 130, 0.18)'
  for (let x = first(view.x); x < view.width; x += spacing) {
    for (let y = first(view.y); y < view.height; y += spacing) {
      c.fillRect(Math.round(x) - 0.75, Math.round(y) - 0.75, 1.5, 1.5)
    }
  }
  c.restore()
}

function drawCurrentDots(
  c: Context,
  a: Point,
  b: Point,
  current: number,
  flowOffset: number,
  dark: boolean,
  crossingPts: Point[] = [],
) {
  const absI = Math.abs(current)
  if (absI < 5e-6) return
  const len = distance(a, b)
  if (len < 6) return
  const dir = current > 0 ? 1 : -1
  const dx = (b.x - a.x) / len
  const dy = (b.y - a.y) / len
  // Log-scaled speed so 0.5 mA and 5 A are both visibly animated
  const speed = 16 + 18 * Math.log10(1 + absI * 1000)
  const spacing = 26
  const phase = (((dir * flowOffset * speed) % spacing) + spacing) % spacing
  const alpha = Math.min(0.95, 0.35 + 0.2 * Math.log10(1 + absI * 2000))

  c.save()
  c.fillStyle = dark ? `rgba(255, 208, 92, ${alpha})` : `rgba(234, 130, 0, ${alpha})`
  for (let s = phase; s < len; s += spacing) {
    const px = a.x + dx * s
    const py = a.y + dy * s
    // Don't draw a current arrow directly on top of a jump arc bridge
    if (crossingPts.some((cp) => Math.hypot(cp.x - px, cp.y - py) < 11)) continue
    const ang = Math.atan2(dy * dir, dx * dir)
    c.save()
    c.translate(px, py)
    c.rotate(ang)
    c.beginPath()
    c.moveTo(4.2, 0)
    c.lineTo(-2.6, -2.8)
    c.lineTo(-1.2, 0)
    c.lineTo(-2.6, 2.8)
    c.closePath()
    c.fill()
    c.restore()
  }
  c.restore()
}

function traceWirePathWithCrossings(
  c: Context,
  item: Item,
  screenPts: Point[],
  crossings: WireCrossing[],
  view: Projection,
) {
  const jumpR = Math.max(5.5, Math.min(9.5, 7.2 * view.unit))
  c.beginPath()
  c.moveTo(screenPts[0].x, screenPts[0].y)

  for (let k = 0; k < screenPts.length - 1; k++) {
    const a = screenPts[k]
    const b = screenPts[k + 1]
    const segCrossings = crossings
      .filter((cr) => cr.jumperWireId === item.id && cr.segIndex === k)
      .map((cr) => {
        const sp = view.screen(cr.pos)
        const d = distance(a, sp)
        return { sp, d }
      })
      .sort((u, v) => u.d - v.d)

    if (segCrossings.length === 0) {
      c.lineTo(b.x, b.y)
      continue
    }

    const segLen = distance(a, b)
    if (segLen < 1e-3) continue
    const ux = (b.x - a.x) / segLen
    const uy = (b.y - a.y) / segLen
    const segAngle = Math.atan2(uy, ux)
    // Arch upward (toward -y) for horizontal wires, or left-normal for vertical wires
    const archCcw = ux >= 0 ? false : true
    const startAng = segAngle + Math.PI
    const endAng = segAngle

    for (const { sp, d } of segCrossings) {
      if (d <= jumpR + 1 || d >= segLen - jumpR - 1) continue
      const entryX = sp.x - ux * jumpR
      const entryY = sp.y - uy * jumpR
      c.lineTo(entryX, entryY)
      c.arc(sp.x, sp.y, jumpR, startAng, endAng, archCcw)
    }
    c.lineTo(b.x, b.y)
  }
}

export function drawCircuitWires(
  c: Context,
  scene: Scene,
  view: Projection,
  selection: Set<string>,
  dark: boolean,
  visual?: CircuitVisual,
) {
  const wireBase = dark ? '#4ade80' : '#15803d'
  const wireSelected = dark ? '#72aaff' : '#2465d4'
  const wireReadings = visual?.wireReadings
  const crossings = visual?.wireCrossings ?? []
  const crossingScreenPts = crossings.map((cr) => view.screen(cr.pos))

  for (const item of scene.items) {
    if (!isCircuitWire(item.kind)) continue
    const pts = wirePolyline(item).map((p) => view.screen(p))
    if (pts.length < 2) continue
    const isSel = selection.has(item.id)
    const wr = wireReadings?.get(item.id)

    c.save()
    c.lineCap = 'round'
    c.lineJoin = 'round'
    if (isSel) {
      c.strokeStyle = dark ? 'rgba(114, 170, 255, 0.28)' : 'rgba(36, 101, 212, 0.22)'
      c.lineWidth = 7.5
      traceWirePathWithCrossings(c, item, pts, crossings, view)
      c.stroke()
    }
    c.strokeStyle = isSel ? wireSelected : wireBase
    c.lineWidth = isSel ? 2.8 : 2.3
    traceWirePathWithCrossings(c, item, pts, crossings, view)
    c.stroke()
    c.restore()

    if (visual?.showFlow && wr && wr.segments.length > 0) {
      for (const seg of wr.segments) {
        drawCurrentDots(
          c,
          view.screen(seg.a),
          view.screen(seg.b),
          seg.current,
          visual.flowOffset,
          dark,
          crossingScreenPts,
        )
      }
    }
  }
}

function drawCircuitComponentShape(
  c: Context,
  item: Item,
  scene: Scene,
  view: Projection,
  dark: boolean,
  selected: boolean,
  reading: ComponentReading | undefined,
  t: T,
  labels: boolean,
  hasAc: boolean,
  ghost = false,
) {
  const center = view.screen(item.a)
  const u = view.unit
  const p = item.circuit ?? {}
  const fg = selected ? (dark ? '#72aaff' : '#2465d4') : dark ? '#e2ecfa' : '#1c314f'
  const leadColor = selected ? fg : dark ? '#9bb0ca' : '#4a607a'
  const gold = dark ? '#ffcc55' : '#d97706'
  const cyan = dark ? '#68cff9' : '#0284c7'
  const purple = dark ? '#c4a1ff' : '#7c3aed'
  const green = dark ? '#4ade80' : '#16a34a'
  const coral = dark ? '#ff7c8a' : '#dc2626'
  const cardFill = dark ? '#182233' : '#ffffff'

  c.save()
  if (ghost) c.globalAlpha = 0.55
  c.translate(center.x, center.y)
  c.rotate(item.angle * rad)
  c.lineCap = 'round'
  c.lineJoin = 'round'

  const lw = Math.max(1.5, 2.1 * Math.min(1.4, u))

  // Selection halo
  if (selected && !ghost) {
    c.save()
    c.strokeStyle = dark ? 'rgba(114, 170, 255, 0.35)' : 'rgba(36, 101, 212, 0.25)'
    c.fillStyle = dark ? 'rgba(114, 170, 255, 0.08)' : 'rgba(36, 101, 212, 0.07)'
    c.lineWidth = 1.5
    c.setLineDash([4, 3])
    const rx = item.kind === 'ground' ? 22 * u : item.kind === 'bridgeRectifier' ? 58 * u : 38 * u
    const topY =
      item.kind === 'rheostat'
        ? -38 * u
        : item.kind === 'ground'
          ? -6 * u
          : item.kind === 'bridgeRectifier'
            ? -58 * u
            : -26 * u
    const botY = item.kind === 'ground' ? 30 * u : item.kind === 'bridgeRectifier' ? 58 * u : 26 * u
    roundRectPath(c, -rx, topY, rx * 2, botY - topY, 8)
    c.fill()
    c.stroke()
    c.restore()
  }

  switch (item.kind) {
    case 'dcSource': {
      // Leads
      c.strokeStyle = leadColor
      c.lineWidth = lw
      c.beginPath()
      c.moveTo(-40 * u, 0)
      c.lineTo(-8 * u, 0)
      c.moveTo(8 * u, 0)
      c.lineTo(40 * u, 0)
      c.stroke()
      // Positive long thin plate at -8u, Negative short thick plate at +8u
      c.strokeStyle = gold
      c.lineWidth = lw * 1.1
      c.beginPath()
      c.moveTo(-8 * u, -19 * u)
      c.lineTo(-8 * u, 19 * u)
      c.stroke()
      c.lineWidth = lw * 2.2
      c.beginPath()
      c.moveTo(8 * u, -11 * u)
      c.lineTo(8 * u, 11 * u)
      c.stroke()
      // + and - markers
      c.fillStyle = gold
      c.font = `700 ${Math.max(10, 12 * u)}px sans-serif`
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.fillText('+', -19 * u, -12 * u)
      c.fillText('−', 19 * u, -12 * u)
      // Dashed internal resistance hint if r > 0
      if ((p.internalResistance ?? 1) > 0) {
        c.save()
        c.strokeStyle = dark ? 'rgba(255,204,85,0.4)' : 'rgba(217,119,6,0.45)'
        c.lineWidth = 1
        c.setLineDash([3, 3])
        roundRectPath(c, -26 * u, -23 * u, 52 * u, 46 * u, 5)
        c.stroke()
        c.restore()
      }
      break
    }
    case 'acSource': {
      c.strokeStyle = leadColor
      c.lineWidth = lw
      c.beginPath()
      c.moveTo(-40 * u, 0)
      c.lineTo(-19 * u, 0)
      c.moveTo(19 * u, 0)
      c.lineTo(40 * u, 0)
      c.stroke()
      c.beginPath()
      c.arc(0, 0, 19 * u, 0, Math.PI * 2)
      c.fillStyle = cardFill
      c.fill()
      c.strokeStyle = gold
      c.lineWidth = lw
      c.stroke()
      // Sine wave inside
      c.beginPath()
      c.moveTo(-11 * u, 0)
      c.bezierCurveTo(-5.5 * u, -13 * u, -1 * u, -13 * u, 0, 0)
      c.bezierCurveTo(1 * u, 13 * u, 5.5 * u, 13 * u, 11 * u, 0)
      c.stroke()
      break
    }
    case 'ground': {
      c.strokeStyle = green
      c.lineWidth = lw
      c.beginPath()
      c.moveTo(0, 0)
      c.lineTo(0, 13 * u)
      c.moveTo(-14 * u, 13 * u)
      c.lineTo(14 * u, 13 * u)
      c.moveTo(-9 * u, 19 * u)
      c.lineTo(9 * u, 19 * u)
      c.moveTo(-4 * u, 25 * u)
      c.lineTo(4 * u, 25 * u)
      c.stroke()
      break
    }
    case 'resistor': {
      c.strokeStyle = leadColor
      c.lineWidth = lw
      c.beginPath()
      c.moveTo(-40 * u, 0)
      c.lineTo(-22 * u, 0)
      c.moveTo(22 * u, 0)
      c.lineTo(40 * u, 0)
      c.stroke()
      roundRectPath(c, -22 * u, -10 * u, 44 * u, 20 * u, 2)
      c.fillStyle = cardFill
      c.fill()
      c.strokeStyle = cyan
      c.lineWidth = lw
      c.stroke()
      break
    }
    case 'thermistor': {
      c.strokeStyle = leadColor
      c.lineWidth = lw
      c.beginPath()
      c.moveTo(-40 * u, 0)
      c.lineTo(-22 * u, 0)
      c.moveTo(22 * u, 0)
      c.lineTo(40 * u, 0)
      c.stroke()
      roundRectPath(c, -22 * u, -10 * u, 44 * u, 20 * u, 2)
      c.fillStyle = cardFill
      c.fill()
      c.strokeStyle = cyan
      c.lineWidth = lw
      c.stroke()
      // NTC diagonal slash
      c.strokeStyle = coral
      c.lineWidth = lw * 0.9
      c.beginPath()
      c.moveTo(-19 * u, 16 * u)
      c.lineTo(-12 * u, 16 * u)
      c.lineTo(15 * u, -16 * u)
      c.stroke()
      c.fillStyle = coral
      c.font = `700 ${Math.max(9, 10 * u)}px sans-serif`
      c.textAlign = 'left'
      c.textBaseline = 'middle'
      c.fillText('t°', 16 * u, -14 * u)
      break
    }
    case 'rheostat': {
      const w = Math.max(0, Math.min(1, p.wiper ?? 0.5))
      const wx = (-22 + w * 44) * u
      // Left/right leads A and B
      c.strokeStyle = leadColor
      c.lineWidth = lw
      c.beginPath()
      c.moveTo(-40 * u, 0)
      c.lineTo(-24 * u, 0)
      c.moveTo(24 * u, 0)
      c.lineTo(40 * u, 0)
      c.stroke()
      // Resistor body
      roundRectPath(c, -24 * u, -10 * u, 48 * u, 20 * u, 2)
      c.fillStyle = cardFill
      c.fill()
      c.strokeStyle = cyan
      c.lineWidth = lw
      c.stroke()
      // Highlight active portion A->P
      if (w > 0.01) {
        c.fillStyle = dark ? 'rgba(104, 207, 249, 0.18)' : 'rgba(2, 132, 199, 0.14)'
        c.fillRect(-23 * u, -9 * u, Math.max(0, 46 * w) * u, 18 * u)
      }
      // Wiper stem from P (0, -40) horizontally to wx, then arrow down to (-10)
      c.strokeStyle = gold
      c.lineWidth = lw
      c.beginPath()
      c.moveTo(0, -40 * u)
      c.lineTo(0, -26 * u)
      c.lineTo(wx, -26 * u)
      c.lineTo(wx, -11 * u)
      c.stroke()
      // Arrowhead pointing down onto resistor
      c.fillStyle = gold
      c.beginPath()
      c.moveTo(wx, -10 * u)
      c.lineTo(wx - 4.5 * u, -17 * u)
      c.lineTo(wx + 4.5 * u, -17 * u)
      c.closePath()
      c.fill()
      // Draggable slider knob dot
      if (!ghost) {
        c.beginPath()
        c.arc(wx, -26 * u, 4.2, 0, Math.PI * 2)
        c.fillStyle = gold
        c.fill()
        c.strokeStyle = dark ? '#0f1724' : '#ffffff'
        c.lineWidth = 1.5
        c.stroke()
      }
      break
    }
    case 'bulb': {
      const power = Math.abs(reading?.power ?? 0)
      const rated = Math.max(0.05, p.ratedPower ?? 2)
      const ratio = Math.min(2.5, power / rated)
      const brightness = Math.min(1, Math.sqrt(ratio))
      if (!ghost && brightness > 0.04) {
        const glowR = (22 + brightness * 34) * u
        const grad = c.createRadialGradient(0, 0, 4 * u, 0, 0, glowR)
        if (reading?.overloaded) {
          grad.addColorStop(0, `rgba(255, 110, 90, ${0.75})`)
          grad.addColorStop(0.55, `rgba(255, 165, 60, ${0.35})`)
          grad.addColorStop(1, 'rgba(255, 120, 60, 0)')
        } else {
          grad.addColorStop(0, `rgba(255, 232, 120, ${0.22 + brightness * 0.62})`)
          grad.addColorStop(0.55, `rgba(255, 196, 60, ${brightness * 0.34})`)
          grad.addColorStop(1, 'rgba(255, 196, 60, 0)')
        }
        c.fillStyle = grad
        c.beginPath()
        c.arc(0, 0, glowR, 0, Math.PI * 2)
        c.fill()
      }
      c.strokeStyle = leadColor
      c.lineWidth = lw
      c.beginPath()
      c.moveTo(-40 * u, 0)
      c.lineTo(-18 * u, 0)
      c.moveTo(18 * u, 0)
      c.lineTo(40 * u, 0)
      c.stroke()
      c.beginPath()
      c.arc(0, 0, 18 * u, 0, Math.PI * 2)
      c.fillStyle =
        brightness > 0.05 ? `rgba(255, 224, 110, ${0.18 + brightness * 0.52})` : cardFill
      c.fill()
      c.strokeStyle = reading?.overloaded ? coral : gold
      c.lineWidth = lw
      c.stroke()
      // Cross filament
      const cr = 12.7 * u
      c.beginPath()
      c.moveTo(-cr, -cr)
      c.lineTo(cr, cr)
      c.moveTo(cr, -cr)
      c.lineTo(-cr, cr)
      c.stroke()
      break
    }
    case 'switchSpst': {
      const closed = p.closed ?? true
      c.strokeStyle = leadColor
      c.lineWidth = lw
      c.beginPath()
      c.moveTo(-40 * u, 0)
      c.lineTo(-18 * u, 0)
      c.moveTo(18 * u, 0)
      c.lineTo(40 * u, 0)
      c.stroke()
      // Switch lever
      c.strokeStyle = closed ? green : gold
      c.lineWidth = lw * 1.25
      c.beginPath()
      c.moveTo(-18 * u, 0)
      if (closed) c.lineTo(18 * u, 0)
      else c.lineTo(15 * u, -17 * u)
      c.stroke()
      // Contact dots
      for (const cx of [-18 * u, 18 * u]) {
        c.beginPath()
        c.arc(cx, 0, 3.6, 0, Math.PI * 2)
        c.fillStyle = cardFill
        c.fill()
        c.strokeStyle = fg
        c.lineWidth = 1.7
        c.stroke()
      }
      break
    }
    case 'switchSpdt': {
      const throwIdx = p.throwIndex ?? 0
      c.strokeStyle = leadColor
      c.lineWidth = lw
      c.beginPath()
      c.moveTo(-40 * u, 0)
      c.lineTo(-18 * u, 0)
      c.moveTo(18 * u, -20 * u)
      c.lineTo(40 * u, -20 * u)
      c.moveTo(18 * u, 20 * u)
      c.lineTo(40 * u, 20 * u)
      c.stroke()
      // Lever
      c.strokeStyle = gold
      c.lineWidth = lw * 1.25
      c.beginPath()
      c.moveTo(-18 * u, 0)
      c.lineTo(18 * u, (throwIdx === 0 ? -20 : 20) * u)
      c.stroke()
      for (const [cx, cy] of [
        [-18 * u, 0],
        [18 * u, -20 * u],
        [18 * u, 20 * u],
      ]) {
        c.beginPath()
        c.arc(cx, cy, 3.5, 0, Math.PI * 2)
        c.fillStyle = cardFill
        c.fill()
        c.strokeStyle = fg
        c.lineWidth = 1.7
        c.stroke()
      }
      c.fillStyle = dark ? '#93a1b6' : '#647890'
      c.font = `600 ${Math.max(9, 10 * u)}px sans-serif`
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.fillText('1', 28 * u, -29 * u)
      c.fillText('2', 28 * u, 29 * u)
      break
    }
    case 'capacitor': {
      c.strokeStyle = leadColor
      c.lineWidth = lw
      c.beginPath()
      c.moveTo(-40 * u, 0)
      c.lineTo(-6 * u, 0)
      c.moveTo(6 * u, 0)
      c.lineTo(40 * u, 0)
      c.stroke()
      c.strokeStyle = cyan
      c.lineWidth = lw * 1.4
      c.beginPath()
      c.moveTo(-6 * u, -17 * u)
      c.lineTo(-6 * u, 17 * u)
      c.moveTo(6 * u, -17 * u)
      c.lineTo(6 * u, 17 * u)
      c.stroke()
      // Show live charge polarity signs when charged
      const vCap = reading?.voltage ?? 0
      if (!ghost && Math.abs(vCap) > 0.05) {
        c.fillStyle = vCap > 0 ? coral : cyan
        c.font = `700 ${Math.max(9, 11 * u)}px sans-serif`
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        c.fillText(vCap > 0 ? '+' : '−', -16 * u, -12 * u)
        c.fillStyle = vCap > 0 ? cyan : coral
        c.fillText(vCap > 0 ? '−' : '+', 16 * u, -12 * u)
      }
      break
    }
    case 'inductor': {
      const magEnergy = reading?.energy ?? 0
      if (!ghost && magEnergy > 1e-4) {
        const glow = Math.min(0.65, 0.15 + Math.sqrt(magEnergy) * 0.6)
        c.save()
        c.fillStyle = `rgba(189, 150, 255, ${glow * 0.45})`
        c.beginPath()
        c.ellipse(0, -4 * u, 26 * u, 14 * u, 0, 0, Math.PI * 2)
        c.fill()
        c.restore()
      }
      c.strokeStyle = leadColor
      c.lineWidth = lw
      c.beginPath()
      c.moveTo(-40 * u, 0)
      c.lineTo(-24 * u, 0)
      c.moveTo(24 * u, 0)
      c.lineTo(40 * u, 0)
      c.stroke()
      // 4 semicircular coil loops
      c.strokeStyle = purple
      c.lineWidth = lw * 1.15
      c.beginPath()
      for (let k = 0; k < 4; k++) {
        const cx = (-18 + k * 12) * u
        c.arc(cx, 0, 6 * u, Math.PI, 0, false)
      }
      c.stroke()
      break
    }
    case 'diode': {
      const conducting = (reading?.current ?? 0) > 1e-4
      c.strokeStyle = leadColor
      c.lineWidth = lw
      c.beginPath()
      c.moveTo(-40 * u, 0)
      c.lineTo(-12 * u, 0)
      c.moveTo(12 * u, 0)
      c.lineTo(40 * u, 0)
      c.stroke()
      c.beginPath()
      c.moveTo(-12 * u, -13 * u)
      c.lineTo(12 * u, 0)
      c.lineTo(-12 * u, 13 * u)
      c.closePath()
      c.fillStyle = conducting
        ? dark
          ? 'rgba(74, 222, 128, 0.4)'
          : 'rgba(22, 163, 74, 0.3)'
        : dark
          ? 'rgba(104, 207, 249, 0.14)'
          : 'rgba(2, 132, 199, 0.12)'
      c.fill()
      c.strokeStyle = conducting ? green : cyan
      c.lineWidth = lw
      c.stroke()
      c.beginPath()
      c.moveTo(12 * u, -13 * u)
      c.lineTo(12 * u, 13 * u)
      c.lineWidth = lw * 1.3
      c.stroke()
      break
    }
    case 'bridgeRectifier': {
      const d = 44 * u
      const activeDiodes = reading?.bridgeDiodes ?? [false, false, false, false]
      // External leads from the 4 pins to the 4 diamond vertices
      c.strokeStyle = leadColor
      c.lineWidth = lw
      c.beginPath()
      c.moveTo(0, -60 * u)
      c.lineTo(0, -d)
      c.moveTo(0, 60 * u)
      c.lineTo(0, d)
      c.moveTo(-60 * u, 0)
      c.lineTo(-d, 0)
      c.moveTo(60 * u, 0)
      c.lineTo(d, 0)
      c.stroke()

      // 4 diamond edges with textbook 45° diodes:
      // D1: (-d, 0) -> (0, -d), D2: (0, -d) -> (d, 0), D3: (-d, 0) -> (0, d), D4: (0, d) -> (d, 0)
      const edges: {
        ax: number
        ay: number
        kx: number
        ky: number
        label: string
        lx: number
        ly: number
        on: boolean
      }[] = [
        {
          ax: -d,
          ay: 0,
          kx: 0,
          ky: -d,
          label: 'D1',
          lx: -38 * u,
          ly: -34 * u,
          on: activeDiodes[0],
        },
        { ax: 0, ay: -d, kx: d, ky: 0, label: 'D2', lx: 38 * u, ly: -34 * u, on: activeDiodes[1] },
        { ax: -d, ay: 0, kx: 0, ky: d, label: 'D3', lx: -38 * u, ly: 34 * u, on: activeDiodes[2] },
        { ax: 0, ay: d, kx: d, ky: 0, label: 'D4', lx: 38 * u, ly: 34 * u, on: activeDiodes[3] },
      ]

      for (const e of edges) {
        const mx = (e.ax + e.kx) / 2
        const my = (e.ay + e.ky) / 2
        const ang = Math.atan2(e.ky - e.ay, e.kx - e.ax)
        const col = e.on ? green : cyan

        // Edge line
        c.strokeStyle = col
        c.lineWidth = lw
        c.beginPath()
        c.moveTo(e.ax, e.ay)
        c.lineTo(e.kx, e.ky)
        c.stroke()

        // Diode triangle + cathode bar centered at midpoint
        c.save()
        c.translate(mx, my)
        c.rotate(ang)
        const s = 9 * u
        c.beginPath()
        c.moveTo(-s, -s * 0.95)
        c.lineTo(s, 0)
        c.lineTo(-s, s * 0.95)
        c.closePath()
        c.fillStyle = e.on
          ? dark
            ? 'rgba(74, 222, 128, 0.48)'
            : 'rgba(22, 163, 74, 0.32)'
          : cardFill
        c.fill()
        c.strokeStyle = col
        c.lineWidth = lw * 0.95
        c.stroke()
        c.beginPath()
        c.moveTo(s, -s * 0.95)
        c.lineTo(s, s * 0.95)
        c.lineWidth = lw * 1.2
        c.stroke()
        c.restore()

        // Upright D1..D4 label outside each corner
        c.save()
        c.translate(e.lx, e.ly)
        c.rotate(-item.angle * rad)
        c.fillStyle = e.on ? green : dark ? '#b8c7dc' : '#2e4360'
        c.font = `600 ${Math.max(10, 11 * u)}px sans-serif`
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        c.fillText(e.label, 0, 0)
        c.restore()
      }

      // Terminal polarity markers (+, -, ~)
      const marks: [number, number, string, string][] = [
        [10 * u, -53 * u, '~', gold],
        [10 * u, 53 * u, '~', gold],
        [-52 * u, -10 * u, '−', cyan],
        [52 * u, -10 * u, '+', coral],
      ]
      for (const [mx, my, txt, col] of marks) {
        c.save()
        c.translate(mx, my)
        c.rotate(-item.angle * rad)
        c.fillStyle = col
        c.font = `700 ${Math.max(10, 11 * u)}px sans-serif`
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        c.fillText(txt, 0, 0)
        c.restore()
      }
      break
    }
    case 'transformer': {
      c.strokeStyle = leadColor
      c.lineWidth = lw
      c.beginPath()
      // Primary leads
      c.moveTo(-40 * u, -20 * u)
      c.lineTo(-16 * u, -20 * u)
      c.moveTo(-40 * u, 20 * u)
      c.lineTo(-16 * u, 20 * u)
      // Secondary leads
      c.moveTo(40 * u, -20 * u)
      c.lineTo(16 * u, -20 * u)
      c.moveTo(40 * u, 20 * u)
      c.lineTo(16 * u, 20 * u)
      c.stroke()
      // Primary coils (left)
      c.strokeStyle = purple
      c.lineWidth = lw * 1.05
      for (let k = 0; k < 4; k++) {
        c.beginPath()
        c.arc(-16 * u, (-15 + k * 10) * u, 5 * u, -Math.PI / 2, Math.PI / 2, false)
        c.stroke()
      }
      // Secondary coils (right)
      for (let k = 0; k < 4; k++) {
        c.beginPath()
        c.arc(16 * u, (-15 + k * 10) * u, 5 * u, Math.PI / 2, -Math.PI / 2, false)
        c.stroke()
      }
      // Iron core double bar
      c.strokeStyle = gold
      c.lineWidth = lw
      c.beginPath()
      c.moveTo(-3.5 * u, -22 * u)
      c.lineTo(-3.5 * u, 22 * u)
      c.moveTo(3.5 * u, -22 * u)
      c.lineTo(3.5 * u, 22 * u)
      c.stroke()
      break
    }
    case 'galvanometer':
    case 'ammeter':
    case 'voltmeter': {
      const meterColor =
        item.kind === 'galvanometer' ? green : item.kind === 'ammeter' ? coral : cyan
      const radius = item.kind === 'galvanometer' ? 23 * u : 20 * u
      c.strokeStyle = leadColor
      c.lineWidth = lw
      c.beginPath()
      c.moveTo(-40 * u, 0)
      c.lineTo(-radius, 0)
      c.moveTo(radius, 0)
      c.lineTo(40 * u, 0)
      c.stroke()

      c.beginPath()
      c.arc(0, 0, radius, 0, Math.PI * 2)
      c.fillStyle = cardFill
      c.fill()
      c.strokeStyle = reading?.overloaded ? coral : meterColor
      c.lineWidth = lw * 1.15
      c.stroke()

      // Polarity + / -
      c.fillStyle = coral
      c.font = `700 ${Math.max(9, 10 * u)}px sans-serif`
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.fillText('+', -radius - 8 * u, -9 * u)
      c.fillStyle = leadColor
      c.fillText('−', radius + 8 * u, -9 * u)

      if (item.kind === 'galvanometer') {
        // Keep dial upright even if component is rotated!
        c.save()
        c.rotate(-item.angle * rad)
        const centerZero = !!p.centerZero
        // Scale arc
        const arcR = radius * 0.72
        const pivotY = radius * 0.42
        c.strokeStyle = dark ? 'rgba(189, 201, 217, 0.5)' : 'rgba(57, 78, 104, 0.5)'
        c.lineWidth = 1.2
        c.beginPath()
        c.arc(0, pivotY, arcR, -Math.PI * 0.82, -Math.PI * 0.18)
        c.stroke()
        // Tick marks
        for (let k = 0; k <= 4; k++) {
          const ang = -Math.PI * 0.82 + (k / 4) * Math.PI * 0.64
          c.beginPath()
          c.moveTo(Math.cos(ang) * (arcR - 3), pivotY + Math.sin(ang) * (arcR - 3))
          c.lineTo(Math.cos(ang) * (arcR + 2), pivotY + Math.sin(ang) * (arcR + 2))
          c.stroke()
        }
        // Needle angle based on live deflection
        const rawDefl = reading?.deflection ?? 0
        const clamped = centerZero
          ? Math.max(-1.12, Math.min(1.12, rawDefl))
          : Math.max(-0.08, Math.min(1.12, rawDefl))
        const needleAngle = centerZero
          ? -Math.PI / 2 + clamped * (Math.PI * 0.32)
          : -Math.PI * 0.82 + clamped * (Math.PI * 0.64)
        c.strokeStyle = reading?.overloaded ? coral : gold
        c.lineWidth = 2
        c.beginPath()
        c.moveTo(0, pivotY)
        c.lineTo(Math.cos(needleAngle) * (arcR + 2), pivotY + Math.sin(needleAngle) * (arcR + 2))
        c.stroke()
        // Center pivot & 'G'
        c.beginPath()
        c.arc(0, pivotY, 2.5, 0, Math.PI * 2)
        c.fillStyle = fg
        c.fill()
        c.fillStyle = meterColor
        c.font = `700 ${Math.max(10, 11 * u)}px sans-serif`
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        c.fillText('G', 0, radius * 0.66)
        c.restore()
      } else {
        c.save()
        c.rotate(-item.angle * rad)
        c.fillStyle = meterColor
        c.font = `700 ${Math.max(13, 16 * u)}px sans-serif`
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        c.fillText(item.kind === 'ammeter' ? 'A' : 'V', 0, 0.5)
        c.restore()
      }
      break
    }
  }

  c.restore()

  // Draw pins (terminal dots)
  if (!ghost) {
    const pins = componentPins(item)
    for (const pin of pins) {
      const sp = view.screen(pin.world)
      c.save()
      c.beginPath()
      c.arc(sp.x, sp.y, 3.2, 0, Math.PI * 2)
      c.fillStyle = dark ? '#151c28' : '#ffffff'
      c.fill()
      c.lineWidth = 1.6
      c.strokeStyle = selected ? (dark ? '#72aaff' : '#2465d4') : dark ? '#647890' : '#7b8fa8'
      c.stroke()
      c.restore()
    }
  }

  if (ghost) return

  // Component labels & live value badges (always upright in screen space, non-overlapping)
  const sinA = Math.sin(item.angle * rad)
  const cosA = Math.cos(item.angle * rad)
  const isDiagonal = Math.abs(sinA) > 0.25 && Math.abs(cosA) > 0.25
  const isVertical = !isDiagonal && Math.abs(sinA) > 0.7
  const hasBadge =
    !!reading &&
    (item.kind === 'galvanometer' ||
      item.kind === 'ammeter' ||
      item.kind === 'voltmeter' ||
      (item.kind === 'bulb' && reading.overloaded) ||
      (item.kind === 'dcSource' && reading.overloaded) ||
      (selected && item.kind !== 'ground'))

  let diagOutX = 0
  let diagOutY = -1
  if (isDiagonal) {
    // Orient diagonal component labels outward away from nearby sibling diagonal parts (e.g. diamond bridge)
    let sumX = 0
    let sumY = 0
    let count = 0
    for (const other of scene.items) {
      if (other.id === item.id || other.kind !== item.kind) continue
      if (distance(other.a, item.a) < 120) {
        sumX += other.a.x
        sumY += other.a.y
        count++
      }
    }
    if (count > 0) {
      const awayX = item.a.x - sumX / count
      const awayY = item.a.y - sumY / count
      const len = Math.hypot(awayX, awayY) || 1
      diagOutX = awayX / len
      diagOutY = awayY / len
    }
  }

  const sideX = center.x + (item.kind === 'galvanometer' ? 28 : 25) * u
  const labelX = isDiagonal ? center.x + diagOutX * 26 * u : isVertical ? sideX : center.x
  const labelY = isDiagonal
    ? center.y + diagOutY * 26 * u
    : isVertical
      ? center.y + (hasBadge ? -10 : 0)
      : item.kind === 'rheostat'
        ? center.y - 49 * u
        : center.y - 30 * u
  const badgeX = isDiagonal ? center.x + diagOutX * 42 * u : isVertical ? sideX : center.x
  const badgeY = isDiagonal
    ? center.y + diagOutY * 42 * u
    : isVertical
      ? center.y + (labels ? 11 : 0)
      : center.y + (item.kind === 'galvanometer' ? 34 : 30) * u
  const badgeAlign: 'center' | 'left' = isVertical ? 'left' : 'center'

  if (labels && item.kind !== 'ground' && item.kind !== 'bridgeRectifier') {
    c.save()
    c.font = '500 10.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif'
    c.fillStyle = dark ? '#b8c7dc' : '#435874'
    c.textAlign = isVertical ? 'left' : 'center'
    c.textBaseline = 'middle'
    let paramText = ''
    switch (item.kind) {
      case 'dcSource':
        paramText = `${p.emf ?? 6}V, r=${p.internalResistance ?? 1}Ω`
        break
      case 'acSource':
        paramText = `${p.emf ?? 12}V~ ${p.frequency ?? 2}Hz`
        break
      case 'resistor':
        paramText = formatResistance(p.resistance ?? 10)
        break
      case 'rheostat':
        paramText = `${formatResistance((p.wiper ?? 0.5) * (p.resistance ?? 50))}/${formatResistance(p.resistance ?? 50)}`
        break
      case 'bulb':
        paramText = `${formatResistance(p.resistance ?? 10)}`
        break
      case 'thermistor':
        paramText = `${Math.round(p.temperature ?? 25)}°C·${formatResistance(thermistorResistance(item))}`
        break
      case 'capacitor':
        paramText = `${p.capacitance ?? 500}µF`
        break
      case 'inductor':
        paramText = `${p.inductance ?? 500}mH${(p.resistance ?? 0) > 0 ? `, ${p.resistance}Ω` : ''}`
        break
      case 'transformer':
        paramText = `${p.primaryTurns ?? 200}:${p.secondaryTurns ?? 100}`
        break
      case 'galvanometer':
        paramText = `${p.fullScaleCurrent ?? 1}mA/${p.resistance ?? 100}Ω`
        break
      default:
        paramText = ''
    }
    const nameStr = displayName(item, t)
    const text = paramText
      ? item.kind === 'galvanometer' ||
        item.kind === 'dcSource' ||
        item.kind === 'acSource' ||
        item.kind === 'capacitor' ||
        item.kind === 'resistor'
        ? paramText
        : `${nameStr} (${paramText})`
      : nameStr
    c.fillText(text, labelX, labelY)
    c.restore()
  }

  // Live telemetry badges right on meters & key elements
  if (reading) {
    if (item.kind === 'galvanometer') {
      const pct = Math.round((reading.deflection ?? 0) * 100)
      const txt = reading.overloaded
        ? `${formatCurrent(reading.current)} · ${t('过载', 'OVR')}`
        : `${formatCurrent(reading.current)} (${pct}%)`
      drawBadge(c, badgeX, badgeY, txt, dark, green, reading.overloaded, badgeAlign)
    } else if (item.kind === 'ammeter') {
      const val = hasAc ? reading.iRms : reading.current
      const txt = hasAc ? `${formatCurrent(val)} RMS` : formatCurrent(val)
      drawBadge(c, badgeX, badgeY, txt, dark, coral, false, badgeAlign)
    } else if (item.kind === 'voltmeter') {
      const val = hasAc ? reading.vRms : reading.voltage
      const txt = hasAc ? `${formatVoltage(val)} RMS` : formatVoltage(val)
      drawBadge(c, badgeX, badgeY, txt, dark, cyan, false, badgeAlign)
    } else if (item.kind === 'bulb' && reading.overloaded) {
      drawBadge(c, badgeX, badgeY, t('过载!', 'Overload!'), dark, coral, true, badgeAlign)
    } else if (item.kind === 'dcSource' && reading.overloaded) {
      drawBadge(c, badgeX, badgeY, t('短路!', 'Short!'), dark, coral, true, badgeAlign)
    } else if (selected && item.kind !== 'ground') {
      const txt = `${formatVoltage(reading.voltage)} · ${formatCurrent(reading.current)}`
      const by = item.kind === 'bridgeRectifier' ? center.y + 72 * u : badgeY
      drawBadge(c, badgeX, by, txt, dark, undefined, false, badgeAlign)
    }
  }
}

export function drawCircuitElements(
  c: Context,
  scene: Scene,
  view: Projection,
  selection: string[],
  dark: boolean,
  t: T,
  labels: boolean,
  visual?: CircuitVisual,
) {
  const sel = new Set(selection)
  const readings = visual?.readings
  const hasAc = visual?.hasAc ?? false

  // 1. Draw wires and current particles
  drawCircuitWires(c, scene, view, sel, dark, visual)

  // 2. Draw all components
  for (const item of scene.items) {
    if (!isCircuitComponent(item.kind)) continue
    drawCircuitComponentShape(
      c,
      item,
      scene,
      view,
      dark,
      sel.has(item.id),
      readings?.get(item.id),
      t,
      labels,
      hasAc,
      false,
    )
  }

  // 2.5 Draw solid junction dots (实心圆点) & KCL branch arrows for selected junction
  const junctionNodes = visual?.junctionNodes ?? []
  const dotFill = dark ? '#4ade80' : '#15803d'
  const selAccent = dark ? '#68cff9' : '#2465d4'
  if (junctionNodes.length > 0) {
    c.save()
    for (const jn of junctionNodes) {
      const sp = view.screen(jn.pos)
      const isSelected = visual?.selectedJunctionKey === jn.key
      const isHovered = visual?.hoverJunctionKey === jn.key
      if (isSelected || isHovered) {
        c.beginPath()
        c.arc(sp.x, sp.y, isSelected ? 10 : 8.5, 0, Math.PI * 2)
        c.fillStyle = isSelected
          ? dark
            ? 'rgba(104, 207, 249, 0.22)'
            : 'rgba(36, 101, 212, 0.16)'
          : dark
            ? 'rgba(74, 222, 128, 0.2)'
            : 'rgba(21, 128, 61, 0.16)'
        c.fill()
        c.strokeStyle = isSelected ? selAccent : dotFill
        c.lineWidth = 1.8
        c.stroke()
      }
      // Solid filled junction dot (实心结合点)
      c.beginPath()
      c.arc(sp.x, sp.y, isSelected ? 5.2 : 4.5, 0, Math.PI * 2)
      c.fillStyle = isSelected ? selAccent : dotFill
      c.fill()
    }
    c.restore()

    // Draw hover prompt for un-selected junction
    if (visual?.hoverJunctionKey && visual.hoverJunctionKey !== visual.selectedJunctionKey) {
      const hovered = junctionNodes.find((n) => n.key === visual.hoverJunctionKey)
      if (hovered) {
        const sp = view.screen(hovered.pos)
        drawBadge(
          c,
          sp.x,
          sp.y - 19,
          t('点击查看节点电流 (KCL)', 'Click for node KCL'),
          dark,
          dotFill,
        )
      }
    }

    // Draw detailed KCL inflow / outflow arrows & labels around the selected junction node
    if (visual?.selectedJunctionKey) {
      const activeNode = junctionNodes.find((n) => n.key === visual.selectedJunctionKey)
      if (activeNode) {
        const sp = view.screen(activeNode.pos)
        const inColor = dark ? '#34d399' : '#059669'
        const outColor = dark ? '#fb923c' : '#ea580c'
        const zeroColor = dark ? '#93a1b6' : '#647890'
        for (const br of activeNode.branches) {
          const isIn = br.current > 1e-7
          const isOut = br.current < -1e-7
          const col = isIn ? inColor : isOut ? outColor : zeroColor
          const tipDist = 14
          const tailDist = 34
          const pNear = point(sp.x + br.dx * tipDist, sp.y + br.dy * tipDist)
          const pFar = point(sp.x + br.dx * tailDist, sp.y + br.dy * tailDist)
          const from = isIn ? pFar : pNear
          const to = isIn ? pNear : pFar

          if (isIn || isOut) {
            c.save()
            c.strokeStyle = col
            c.fillStyle = col
            c.lineWidth = 2.4
            c.beginPath()
            c.moveTo(from.x, from.y)
            c.lineTo(to.x, to.y)
            c.stroke()
            const ang = Math.atan2(to.y - from.y, to.x - from.x)
            c.translate(to.x, to.y)
            c.rotate(ang)
            c.beginPath()
            c.moveTo(2, 0)
            c.lineTo(-7, -4.2)
            c.lineTo(-5, 0)
            c.lineTo(-7, 4.2)
            c.closePath()
            c.fill()
            c.restore()
          }

          // Label positioned cleanly outward from the branch arrow
          const labelDist = Math.abs(br.dx) > Math.abs(br.dy) ? 62 : 46
          const lx = sp.x + br.dx * labelDist
          const ly = sp.y + br.dy * labelDist + (Math.abs(br.dx) > 0.7 ? -13 : 0)
          const tag = isIn
            ? `${t('入', 'IN')} ${formatCurrent(br.current)}`
            : isOut
              ? `${t('出', 'OUT')} ${formatCurrent(-br.current)}`
              : '0 A'
          drawBadge(c, lx, ly, tag, dark, col)
        }
      }
    }
  } else if (visual?.junctions?.length) {
    c.save()
    for (const j of visual.junctions) {
      const sp = view.screen(j)
      c.beginPath()
      c.arc(sp.x, sp.y, 4.5, 0, Math.PI * 2)
      c.fillStyle = dotFill
      c.fill()
    }
    c.restore()
  }

  // 3. Draw component placement ghost
  if (visual?.componentGhost) {
    drawCircuitComponentShape(
      c,
      visual.componentGhost,
      scene,
      view,
      dark,
      true,
      undefined,
      t,
      false,
      false,
      true,
    )
  }

  // 4. Draw in-progress orthogonal wire preview
  if (visual?.wireDraft && visual.wireDraft.points.length >= 2) {
    const pts = visual.wireDraft.points.map((p) => view.screen(p))
    c.save()
    c.strokeStyle = dark ? '#68cff9' : '#0284c7'
    c.lineWidth = 2.4
    c.setLineDash([6, 4])
    c.lineCap = 'round'
    c.lineJoin = 'round'
    c.beginPath()
    c.moveTo(pts[0].x, pts[0].y)
    for (let k = 1; k < pts.length; k++) c.lineTo(pts[k].x, pts[k].y)
    c.stroke()
    // Waypoint dots
    c.setLineDash([])
    for (let k = 0; k < pts.length; k++) {
      c.beginPath()
      c.arc(pts[k].x, pts[k].y, k === 0 || k === pts.length - 1 ? 4.5 : 3, 0, Math.PI * 2)
      c.fillStyle = dark ? '#68cff9' : '#0284c7'
      c.fill()
    }
    c.restore()
  }

  // 5. Draw hover pin highlight ring + label tooltip (Multisim style)
  const pinToHighlight = visual?.wireDraft?.targetPin ?? visual?.hoverPin?.pin
  if (pinToHighlight) {
    const sp = view.screen(pinToHighlight.world)
    c.save()
    c.beginPath()
    c.arc(sp.x, sp.y, 7.5, 0, Math.PI * 2)
    c.fillStyle = dark ? 'rgba(74, 222, 128, 0.24)' : 'rgba(22, 163, 74, 0.2)'
    c.fill()
    c.strokeStyle = dark ? '#4ade80' : '#16a34a'
    c.lineWidth = 2
    c.stroke()
    if (pinToHighlight.label) {
      drawBadge(c, sp.x, sp.y - 17, pinToHighlight.label, dark, dark ? '#4ade80' : '#15803d')
    }
    c.restore()
  }
}
