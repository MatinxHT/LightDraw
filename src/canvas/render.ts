// SPDX-License-Identifier: GPL-3.0-only

import { displayName, type T } from '../i18n/catalog'
import {
  add,
  canRotate,
  distance,
  handle,
  isArc,
  isGlass,
  isLine,
  isMass,
  isPoint,
  origin,
  point,
  polar,
  rad,
  type Item,
  type Mode,
  type Point,
  type Scene,
} from '../scene/model'
import {
  gravitationalFieldAt,
  velocityHandlePoint,
  velocityTip,
  type GravityBody,
} from '../simulation/gravity'
import { drawCircuitElements, drawCircuitGridOverlay, type CircuitVisual } from './circuitRender'
import {
  arcAngles,
  bounds,
  clamp,
  glassVertices,
  loopEnds,
  primary,
  type Projection,
} from './geometry'

export type { CircuitVisual }

type Context = CanvasRenderingContext2D
type Preview = {
  item?: Item
  box?: [Point, Point]
  start?: Point
  ghost?: { pos: Point; radius: number; mass: number }
}
export type GravityVisual = {
  bodies: GravityBody[]
  trails?: Map<string, Point[]>
  predictions?: Map<string, Point[]>
  showField: boolean
  showVectors: boolean
  playing: boolean
  velocityBadge?: { tip: Point; speed: number; angleDeg: number }
}
export type Display = { dark: boolean; grid: boolean; labels: boolean }
type Frame = Display & {
  t: T
  scene: Scene
  mode: Mode
  view: Projection
  selection: string[]
  data?: Float64Array
  preview?: Preview
  gravity?: GravityVisual
  circuit?: CircuitVisual
}

function line(c: Context, a: Point, b: Point) {
  c.beginPath()
  c.moveTo(a.x, a.y)
  c.lineTo(b.x, b.y)
  c.stroke()
}
function dot(c: Context, p: Point, r: number, fill: string, stroke?: string) {
  c.beginPath()
  c.arc(p.x, p.y, r, 0, 2 * Math.PI)
  c.fillStyle = fill
  c.fill()
  if (stroke) {
    c.strokeStyle = stroke
    c.stroke()
  }
}
function arrow(c: Context, p: Point, d: number, size = 5) {
  c.beginPath()
  for (const sign of [-1, 1]) {
    const q = add(p, polar(d + sign * 150, size))
    c.moveTo(q.x, q.y)
    c.lineTo(p.x, p.y)
  }
  c.stroke()
}
export function gridInterval(unit: number) {
  let step = 100
  while (step * unit < 74) step *= 2
  while (step * unit > 155) step /= 2
  return step
}
function drawGrid(c: Context, { view, dark }: Frame) {
  const { x, y, width, height, unit, sign } = view
  const step = gridInterval(unit) * unit
  const first = (offset: number) => offset - Math.floor(offset / step) * step
  c.save()
  c.fillStyle = dark ? '#253143' : '#d9e2ed'
  const spacing = step / 4
  for (let i = first(x) - step; i < width; i += spacing) {
    for (let j = first(y) - step; j < height; j += spacing)
      c.fillRect(Math.round(i), Math.round(j), 1.3, 1.3)
  }
  c.lineWidth = 1
  c.strokeStyle = dark ? '#1b2636' : '#e8edf4'
  c.beginPath()
  for (let i = first(x); i < width; i += step) {
    const xx = Math.round(i) + 0.5
    c.moveTo(xx, 0)
    c.lineTo(xx, height)
  }
  for (let j = first(y); j < height; j += step) {
    const yy = Math.round(j) + 0.5
    c.moveTo(0, yy)
    c.lineTo(width, yy)
  }
  c.stroke()
  c.strokeStyle = dark ? '#3a485e' : '#c0cddd'
  c.setLineDash([5, 5])
  line(c, point(0, y + 0.5), point(width, y + 0.5))
  line(c, point(x + 0.5, 0), point(x + 0.5, height))
  c.fillStyle = dark ? '#71829a' : '#8a99ac'
  c.font = '10px ui-monospace, monospace'
  c.textAlign = 'center'
  for (let i = first(x); i < width - 16; i += step)
    if (i > 28) c.fillText(String(+((i - x) / unit).toFixed(2)), i, 18)
  c.textAlign = 'left'
  for (let j = first(y); j < height - 20; j += step)
    if (j > 32) c.fillText(String(+(((j - y) * sign) / unit).toFixed(2)), 9, j + 3)
  c.restore()
}

const spectrum = [
  ['#ae73ff', '#8021db'],
  ['#4895ff', '#1961ef'],
  ['#3ce595', '#02a364'],
  ['#ffd254', '#e09a00'],
  ['#ff5965', '#f12d46'],
]
function light(nm: number, dark: boolean) {
  const index = nm < 420 ? 0 : nm < 500 ? 1 : nm < 565 ? 2 : nm <= 615 ? 3 : 4
  return spectrum[index][dark ? 0 : 1]
}

function rays(c: Context, { data, dark, view }: Frame) {
  if (!data) return
  const { x, y, unit } = view
  const paths = new Map<string, { path: Path2D; color: string; opacity: number }>()
  for (let j = 0; j < data.length; j += 6) {
    const color = light(data[j + 4], dark)
    const opacity = Math.round(clamp(Math.sqrt(data[j + 5]), 0.12, 1) * 16) / 16
    const key = color + opacity
    let group = paths.get(key)
    if (!group) {
      group = { path: new Path2D(), color, opacity }
      paths.set(key, group)
    }
    group.path.moveTo(x + data[j] * unit, y + data[j + 1] * unit)
    group.path.lineTo(x + data[j + 2] * unit, y + data[j + 3] * unit)
  }
  c.save()
  if (dark) c.globalCompositeOperation = 'lighter'
  for (const { path, color, opacity } of paths.values()) {
    c.strokeStyle = color
    if (dark && data.length < 24000) {
      c.globalAlpha = 0.055 * opacity
      c.lineWidth = 6
      c.stroke(path)
      c.globalAlpha = 0.11 * opacity
      c.lineWidth = 2.7
      c.stroke(path)
    }
    c.globalAlpha = opacity * (dark ? 0.87 : 0.85)
    c.lineWidth = dark ? 1.15 : 1.22
    c.stroke(path)
  }
  c.restore()
}

function drawFieldBuffer(
  c: Context,
  data: Float64Array,
  color: string,
  dark: boolean,
  view: Projection,
) {
  const { x, y, unit, width, height } = view
  for (let j = 0; j < data.length;) {
    const count = data[j++]
    if (count === 0) {
      const p = point(x + data[j++] * unit, y - data[j++] * unit),
        value = data[j++]
      if (p.x < 0 || p.y < 0 || p.x > width || p.y > height) continue
      const shade = value > 0 ? (dark ? '#4ade80' : '#16a34a') : dark ? '#22c55e' : '#15803d'
      c.strokeStyle = shade
      const radius = clamp(1.3 + Math.log1p(Math.abs(value) * 1e6) * 1.1, 1.4, 4)
      if (value > 0) dot(c, p, radius * 0.72, shade)
      else {
        line(c, point(p.x - radius, p.y - radius), point(p.x + radius, p.y + radius))
        line(c, point(p.x - radius, p.y + radius), point(p.x + radius, p.y - radius))
      }
      continue
    }
    let px = 0,
      py = 0,
      len = 70
    c.strokeStyle = color
    const path = new Path2D()
    for (let n = 0; n < count; n++) {
      const xx = x + data[j++] * unit,
        yy = y - data[j++] * unit
      if (!n) path.moveTo(xx, yy)
      else {
        path.lineTo(xx, yy)
        len += Math.hypot(xx - px, yy - py)
        if (len >= 148 && xx > 0 && yy > 0 && xx < width && yy < height) {
          arrow(c, point(xx, yy), Math.atan2(yy - py, xx - px) / rad, 6)
          len = 0
        }
      }
      px = xx
      py = yy
    }
    c.globalAlpha = 0.83
    c.stroke(path)
    c.globalAlpha = 1
  }
}

function fields(c: Context, { data, dark, view }: Frame) {
  if (!data || !data.length) return
  const electricLen = data[0]
  const electricData = data.subarray(1, 1 + electricLen)
  const magneticData = data.subarray(1 + electricLen)
  c.save()
  c.lineWidth = 1.3
  c.lineJoin = 'round'
  if (magneticData.length) {
    drawFieldBuffer(c, magneticData, dark ? '#4ade80' : '#16a34a', dark, view)
  }
  if (electricData.length) {
    drawFieldBuffer(c, electricData, dark ? '#60b8ff' : '#1d76cb', dark, view)
  }
  c.restore()
}

function conductor(c: Context, p: Point, current: number, dark: boolean) {
  const edge = dark ? '#73eed7' : '#0a866f'
  c.lineWidth = 2
  dot(c, p, 12, dark ? '#12473f' : '#d3fff6', edge)
  if (current > 0) dot(c, p, 3.2, edge)
  if (current < 0) {
    line(c, add(p, point(-4, -4)), add(p, point(4, 4)))
    line(c, add(p, point(-4, 4)), add(p, point(4, -4)))
  }
}

function massColor(mass: number, dark: boolean) {
  if (mass >= 300)
    return {
      fill: dark ? '#ffb94a' : '#e49108',
      edge: dark ? '#ffe09e' : '#b26b00',
      glow: dark ? '#ffb94a55' : '#e4910838',
      trail: dark ? '#ffc86a' : '#d68500',
    }
  if (mass >= 40)
    return {
      fill: dark ? '#9a80ff' : '#6c4ee8',
      edge: dark ? '#d2c5ff' : '#4a31b8',
      glow: dark ? '#9a80ff44' : '#6c4ee826',
      trail: dark ? '#b29cff' : '#6c4ee8',
    }
  return {
    fill: dark ? '#56a6ff' : '#2675e8',
    edge: dark ? '#b3d6ff' : '#1651ad',
    glow: dark ? '#56a6ff38' : '#2675e824',
    trail: dark ? '#6db4ff' : '#2271e3',
  }
}

function drawGravityField(c: Context, { gravity, dark, view }: Frame) {
  if (!gravity || !gravity.showField || !gravity.bodies.length) return
  const { width, height, unit, screen, world } = view
  const bodies = gravity.bodies
  const stepPx = 54
  const stepWorld = stepPx / unit
  const topLeft = world(point(0, 0))
  const bottomRight = world(point(width, height))
  const minX = Math.floor(Math.min(topLeft.x, bottomRight.x) / stepWorld) * stepWorld
  const maxX = Math.ceil(Math.max(topLeft.x, bottomRight.x) / stepWorld) * stepWorld
  const minY = Math.floor(Math.min(topLeft.y, bottomRight.y) / stepWorld) * stepWorld
  const maxY = Math.ceil(Math.max(topLeft.y, bottomRight.y) / stepWorld) * stepWorld

  c.save()
  c.lineWidth = 1.25
  c.lineCap = 'round'
  const baseColor = dark ? '138, 174, 248' : '66, 108, 184'

  for (let wx = minX; wx <= maxX; wx += stepWorld) {
    for (let wy = minY; wy <= maxY; wy += stepWorld) {
      let inside = false
      for (const b of bodies) {
        const dx = wx - b.x
        const dy = wy - b.y
        const r = b.radius + 6 / unit
        if (dx * dx + dy * dy < r * r) {
          inside = true
          break
        }
      }
      if (inside) continue
      const g = gravitationalFieldAt(bodies, wx, wy)
      const mag = Math.hypot(g.x, g.y)
      if (mag < 1e-4) continue
      const len = clamp(4 + Math.log1p(mag / 25) * 7.5, 5, 22)
      const alpha = clamp(0.16 + Math.log1p(mag / 40) * 0.16, 0.16, 0.56)
      const p = screen(point(wx, wy))
      if (p.x < -20 || p.y < -20 || p.x > width + 20 || p.y > height + 20) continue
      const ux = g.x / mag
      const uy = (g.y / mag) * view.sign
      const start = point(p.x - ux * len * 0.45, p.y - uy * len * 0.45)
      const end = point(p.x + ux * len * 0.55, p.y + uy * len * 0.55)
      c.strokeStyle = `rgba(${baseColor}, ${alpha.toFixed(3)})`
      line(c, start, end)
      arrow(c, end, Math.atan2(uy, ux) / rad, 4.2)
    }
  }
  c.restore()
}

function drawGravityPaths(c: Context, { gravity, dark, view }: Frame) {
  if (!gravity) return
  const { screen } = view
  const byId = new Map(gravity.bodies.map((b) => [b.id, b]))

  // Predicted trajectories (dashed, shown when paused / editing / placing)
  if (gravity.predictions && gravity.predictions.size > 0) {
    c.save()
    c.lineWidth = 1.6
    c.setLineDash([5, 5])
    c.lineCap = 'round'
    c.lineJoin = 'round'
    for (const [id, pts] of gravity.predictions) {
      if (pts.length < 2) continue
      const body = byId.get(id)
      const palette = massColor(body?.mass ?? 10, dark)
      c.strokeStyle = palette.trail
      c.globalAlpha = id === '__preview__' ? 0.88 : dark ? 0.55 : 0.62
      c.beginPath()
      const first = screen(pts[0])
      c.moveTo(first.x, first.y)
      for (let k = 1; k < pts.length; k++) {
        const pt = screen(pts[k])
        c.lineTo(pt.x, pt.y)
      }
      c.stroke()
    }
    c.restore()
  }

  // Motion trails (solid, fading behind bodies during/after playback)
  if (gravity.trails && gravity.trails.size > 0) {
    c.save()
    c.lineWidth = 2
    c.lineCap = 'round'
    c.lineJoin = 'round'
    for (const [id, pts] of gravity.trails) {
      if (pts.length < 2) continue
      const body = byId.get(id)
      const palette = massColor(body?.mass ?? 10, dark)
      const segs = 4
      for (let s = 0; s < segs; s++) {
        const i0 = Math.floor((s * (pts.length - 1)) / segs)
        const i1 = Math.floor(((s + 1) * (pts.length - 1)) / segs)
        if (i1 <= i0) continue
        c.strokeStyle = palette.trail
        c.globalAlpha = ((s + 1) / segs) * (dark ? 0.72 : 0.68)
        c.beginPath()
        const p0 = screen(pts[i0])
        c.moveTo(p0.x, p0.y)
        for (let k = i0 + 1; k <= i1; k++) {
          const pk = screen(pts[k])
          c.lineTo(pk.x, pk.y)
        }
        c.stroke()
      }
    }
    c.restore()
  }
}

function drawMassVectors(c: Context, i: Item, frame: Frame, selected: boolean) {
  const { dark, view, gravity } = frame
  const { screen, unit } = view
  const center = screen(i.a)
  const showVectors = gravity?.showVectors ?? true

  // Net gravitational force vector F
  if (showVectors && gravity) {
    const body = gravity.bodies.find((b) => b.id === i.id)
    if (body) {
      const fMag = Math.hypot(body.fx, body.fy)
      if (fMag > 1e-3) {
        const len = clamp(14 + Math.log1p(fMag / 600) * 14, 14, 72)
        const ux = body.fx / fMag
        const uy = (body.fy / fMag) * view.sign
        const end = point(center.x + ux * len, center.y + uy * len)
        c.save()
        c.strokeStyle = dark ? '#ff8b66' : '#dc5526'
        c.lineWidth = 1.9
        c.setLineDash([4, 3])
        line(c, center, end)
        c.setLineDash([])
        arrow(c, end, Math.atan2(uy, ux) / rad, 7)
        c.restore()
      }
    }
  }

  // Velocity vector v
  const speed = Math.hypot(i.vx, i.vy)
  const tipWorld = velocityTip(i)
  const tip = screen(tipWorld)
  const arrowPx = distance(center, tip)
  const vColor = dark ? '#45e5c1' : '#088c74'

  if (arrowPx >= 2 && (showVectors || selected)) {
    c.save()
    c.strokeStyle = vColor
    c.lineWidth = selected ? 2.5 : 2
    line(c, center, tip)
    arrow(c, tip, Math.atan2(tip.y - center.y, tip.x - center.x) / rad, selected ? 9 : 7.5)
    c.restore()
  }

  // Velocity handle when selected and paused
  if (selected && !gravity?.playing) {
    const h = screen(velocityHandlePoint(i, unit))
    c.save()
    if (speed * 0.75 * unit < 8) {
      c.strokeStyle = vColor
      c.lineWidth = 1.3
      c.setLineDash([3, 3])
      line(c, center, h)
      c.setLineDash([])
      dot(c, h, 5.5, dark ? '#122434' : '#ffffff', vColor)
    } else {
      dot(c, h, 5.5, '#ffffff', vColor)
    }
    c.restore()
  }
}

function element(c: Context, i: Item, frame: Frame, selected = false) {
  const { dark, view } = frame
  const { screen, unit } = view
  const a = screen(i.a),
    b = screen(i.b),
    mid = screen(origin(i)),
    k = i.kind
  const cyan = dark ? '#66d8ff' : '#087dae',
    muted = dark ? '#afbed3' : '#45596b'
  const gold = dark ? '#ffd66c' : '#dd9005'
  const green = dark ? '#4ce1c5' : '#008e72'
  c.save()
  if (i.hidden) c.globalAlpha *= 0.36
  c.lineWidth = 2
  c.lineCap = 'round'
  c.strokeStyle = muted
  if (k === 'mass') {
    const r = Math.max(4, i.radius * unit)
    const palette = massColor(i.mass, dark)
    const grad = c.createRadialGradient(a.x - r * 0.32, a.y - r * 0.32, r * 0.12, a.x, a.y, r)
    grad.addColorStop(0, '#ffffffcc')
    grad.addColorStop(0.28, palette.fill)
    grad.addColorStop(1, palette.edge)
    if (i.mass >= 300 || selected) {
      c.shadowColor = palette.glow
      c.shadowBlur = i.mass >= 300 ? 18 : 10
    }
    c.beginPath()
    c.arc(a.x, a.y, r, 0, Math.PI * 2)
    c.fillStyle = grad
    c.fill()
    c.shadowBlur = 0
    c.lineWidth = selected ? 2.4 : 1.5
    c.strokeStyle = selected ? (dark ? '#8cc2ff' : '#1b60d1') : palette.edge
    c.stroke()
    c.restore()
    drawMassVectors(c, i, frame, selected)
    return
  }
  if (isGlass(k) || k === 'circleBlocker') {
    c.beginPath()
    if (k === 'circleGlass' || k === 'circleBlocker') {
      c.arc(a.x, a.y, i.radius * unit, 0, 2 * Math.PI)
    } else {
      const [first, ...rest] = glassVertices(i).map(screen)
      c.moveTo(first.x, first.y)
      for (const v of rest) c.lineTo(v.x, v.y)
      c.closePath()
    }
    c.fillStyle = k === 'circleBlocker' ? muted : dark ? '#50caff22' : '#27b6e51c'
    c.strokeStyle = k === 'circleBlocker' ? muted : selected ? (dark ? '#90eaff' : '#2668ce') : cyan
    c.lineWidth = selected ? 2.4 : 1.6
    c.fill()
    c.stroke()
  } else if (k === 'pointSource') {
    const color = light(i.composite ? 580 : i.wavelength, dark)
    c.shadowColor = color
    c.shadowBlur = 15
    dot(c, a, 7, color, '#fff')
    dot(c, a, 3, 'white')
  } else if (k === 'charge') {
    const shade = i.charge === 0 ? muted : i.charge > 0 ? '#fa5a68' : '#438bfc'
    dot(c, a, 15, shade, '#ffffffbf')
    c.strokeStyle = 'white'
    c.lineWidth = 2.4
    if (i.charge !== 0) line(c, add(a, point(-6, 0)), add(a, point(6, 0)))
    if (i.charge > 0) line(c, add(a, point(0, -6)), add(a, point(0, 6)))
  } else if (k === 'verticalWire') conductor(c, a, i.current, dark)
  else if (k === 'verticalLoop') {
    const [left, right] = loopEnds(i).map(screen)
    c.strokeStyle = green
    c.setLineDash([3, 6])
    line(c, left, right)
    c.setLineDash([])
    conductor(c, left, -i.current, dark)
    conductor(c, right, i.current, dark)
  } else if (k === 'loop') {
    c.beginPath()
    c.arc(a.x, a.y, i.radius * unit, 0, Math.PI * 2)
    c.strokeStyle = green
    c.lineWidth = 3
    c.stroke()
    if (i.current)
      for (let n = 0; n < 360; n += 90)
        arrow(c, add(a, polar(n, i.radius * unit)), n - 90 * Math.sign(i.current), 10)
    dot(c, a, 3, green)
  } else if (isArc(k)) {
    const { start, half } = arcAngles(i)
    const r = distance(a, b)
    const arc = (radius: number) => {
      c.beginPath()
      c.arc(b.x, b.y, Math.max(0, radius), (start - half) * rad, (start + half) * rad)
      c.stroke()
    }
    c.lineWidth = 5
    c.strokeStyle = dark ? '#456078' : '#90a9ba'
    arc(r + (k === 'convexMirror' ? -3 : 3))
    c.strokeStyle = k === 'concaveGrating' ? '#b089fa' : cyan
    c.lineWidth = 2
    if (k === 'concaveGrating') c.setLineDash([2, 3])
    arc(r)
  } else if (isLine(k)) {
    const half = distance(a, b) / 2
    c.translate(mid.x, mid.y)
    c.rotate(Math.atan2(b.y - a.y, b.x - a.x))
    const segment = (x1: number, x2: number, y = 0) => line(c, point(x1, y), point(x2, y))
    if (k === 'convexLens' || k === 'concaveLens') {
      const w = clamp(half * 0.095, 4, 26)
      const convex = k === 'convexLens'
      const edge = convex ? 0 : w * 1.35,
        curve = convex ? w * 2 : -w * 0.65
      const fill = c.createLinearGradient(0, -w, 0, w)
      fill.addColorStop(0, '#54d8ff9c')
      fill.addColorStop(0.48, '#6ceaff33')
      fill.addColorStop(1, '#39bef59c')
      c.beginPath()
      c.moveTo(-half, -edge)
      c.quadraticCurveTo(0, -curve, half, -edge)
      c.lineTo(half, edge)
      c.quadraticCurveTo(0, curve, -half, edge)
      c.closePath()
      c.fillStyle = fill
      c.fill()
      c.strokeStyle = cyan
      c.lineWidth = 1.6
      c.stroke()
      if (selected && dark) {
        c.shadowBlur = 9
        c.shadowColor = cyan
        c.stroke()
      }
    } else if (k === 'beam') {
      c.strokeStyle = light(i.composite ? 580 : i.wavelength, dark)
      c.lineWidth = 4
      if (dark) {
        c.shadowBlur = 10
        c.shadowColor = gold
      }
      segment(-half, half)
      c.lineWidth = 1.4
      for (const t of [-1, 1]) {
        dot(c, point(half * t, 0), 3.3, gold)
      }
    } else if (k === 'aperture') {
      c.lineWidth = 6
      c.lineCap = 'butt'
      const gap = Math.min(half, (i.opening * unit) / 2)
      segment(-half, -gap)
      segment(gap, half)
    } else if (k === 'wire' || k === 'plate') {
      c.lineWidth = k === 'plate' ? 7 : 4
      c.strokeStyle =
        k === 'wire' ? green : i.potential === 0 ? muted : i.potential > 0 ? '#ff727b' : '#568ef8'
      segment(-half, half)
      if (k === 'wire' && i.current) arrow(c, point(0, 0), i.current > 0 ? 0 : 180, 12)
    } else if (k === 'transmissionGrating') {
      c.strokeStyle = dark ? '#c29eff' : '#8653c5'
      c.setLineDash([2, 3])
      segment(-half, half, -2)
      segment(-half, half, 2)
    } else if (k === 'splitter') {
      c.lineWidth = 3
      c.strokeStyle = cyan
      c.setLineDash([7, 5])
      segment(-half, half)
    } else {
      c.strokeStyle = dark ? '#475b73' : '#acc1d6'
      c.lineCap = 'butt'
      c.lineWidth = 6
      segment(-half, half, k === 'screen' ? 0 : -3)
      c.lineWidth = 2
      c.strokeStyle = k === 'mirror' ? cyan : muted
      if (k === 'grating') {
        c.setLineDash([2, 3])
        c.strokeStyle = '#ba93ff'
      }
      segment(-half, half)
      if (k === 'screen') for (const t of [-1, 1]) line(c, point(half * t, -5), point(half * t, 5))
    }
  }
  c.restore()
}

function label(c: Context, i: Item, { view, dark, t }: Frame, selected: boolean) {
  const box = bounds(i)
  const p = view.screen(point((box.left + box.right) / 2, view.sign === 1 ? box.bottom : box.top))
  const text =
    i.kind === 'charge'
      ? i.charge + ' nC'
      : i.kind === 'plate'
        ? i.potential + ' V'
        : ['wire', 'verticalWire', 'verticalLoop', 'loop'].includes(i.kind)
          ? i.current + ' A'
          : i.kind === 'mass'
            ? (() => {
                const v = Math.hypot(i.vx, i.vy)
                return v >= 0.5
                  ? `${+i.mass.toFixed(1)} kg · ${Math.round(v)} mm/s`
                  : `${+i.mass.toFixed(1)} kg`
              })()
            : displayName(i, t)
  if (!text) return
  let y = p.y + (isPoint(i.kind) || i.kind === 'verticalLoop' ? 33 : 23)
  if (selected && isGlass(i.kind) && canRotate(i.kind)) {
    const q = view.screen(handle(i))
    if (Math.abs(p.x - q.x) < 85 && Math.abs(y - q.y) < 20) y = q.y + 23
  }
  c.save()
  c.font = '12px system-ui, sans-serif'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillStyle = dark ? '#0d1522de' : '#ffffffe6'
  const width = Math.min(158, c.measureText(text).width + 16)
  if (p.x >= 0 && p.x <= view.width) p.x = clamp(p.x, width / 2 + 2, view.width - width / 2 - 2)
  c.beginPath()
  c.roundRect(p.x - width / 2, y - 11, width, 22, 5)
  c.fill()
  c.fillStyle = selected ? (dark ? '#82c0ff' : '#185bcc') : dark ? '#b3c2d6' : '#526174'
  c.fillText(text, p.x, y, width - 10)
  c.restore()
}

export function draw(c: Context, frame: Frame) {
  drawSimulation(c, frame)
  drawElements(c, frame, false)
}

export function drawSimulation(c: Context, frame: Frame) {
  const { mode, view, dark } = frame
  const { width, height } = view
  c.save()
  c.fillStyle = dark ? '#0d1420' : '#fff'
  c.fillRect(0, 0, width, height)
  if (frame.grid) drawGrid(c, frame)
  if (mode === 'optical') rays(c, frame)
  else if (mode === 'gravitational') {
    drawGravityField(c, frame)
    drawGravityPaths(c, frame)
  } else if (mode === 'circuit') {
    if (frame.grid) drawCircuitGridOverlay(c, view, dark)
  } else fields(c, frame)
  c.restore()
}

export function drawElements(c: Context, frame: Frame, clear = true) {
  const { scene, view, selection, preview, dark } = frame
  const { width, height, screen } = view
  c.save()
  if (clear) c.clearRect(0, 0, width, height)
  if (frame.mode === 'circuit') {
    drawCircuitElements(c, scene, view, selection, dark, frame.t, frame.labels, frame.circuit)
    if (preview?.box) {
      const [a, b] = preview.box.map(screen)
      const accent = dark ? '#79b3ff' : '#2668ce'
      c.fillStyle = '#418eff28'
      c.strokeStyle = accent
      c.lineWidth = 1
      c.fillRect(a.x, a.y, b.x - a.x, b.y - a.y)
      c.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y)
    }
    c.restore()
    return
  }
  const selected = new Set(selection)
  for (const i of scene.items) if (isGlass(i.kind)) element(c, i, frame, selected.has(i.id))
  for (const i of scene.items) if (!isGlass(i.kind)) element(c, i, frame, selected.has(i.id))
  if (frame.labels && scene.items.length < 250)
    for (const i of scene.items) label(c, i, frame, selected.has(i.id))
  const { item, pivot } = primary(scene, selection)
  const accent = dark ? '#79b3ff' : '#2668ce'
  if (item) {
    const p = screen(pivot)
    if (canRotate(item.kind)) {
      const q = screen(handle(item))
      c.strokeStyle = accent
      c.lineWidth = 1.3
      c.setLineDash([4, 4])
      line(c, p, q)
      c.setLineDash([])
      dot(c, q, 5, 'white', '#4290ff')
    }
    c.lineWidth = 1.7
    for (const i of scene.items)
      if (selected.has(i.id)) {
        if (isLine(i.kind))
          for (const end of [i.a, i.b]) dot(c, screen(end), 4, dark ? '#10203a' : 'white', accent)
        if (isPoint(i.kind)) {
          const center = screen(i.a)
          c.beginPath()
          c.arc(center.x, center.y, 20, 0, Math.PI * 2)
          c.strokeStyle = accent
          c.stroke()
        } else if (isMass(i.kind)) {
          const center = screen(i.a)
          c.beginPath()
          c.arc(center.x, center.y, Math.max(4, i.radius * view.unit) + 5, 0, Math.PI * 2)
          c.strokeStyle = accent
          c.setLineDash([4, 3])
          c.stroke()
          c.setLineDash([])
        } else dot(c, screen(origin(i)), 4.5, '#3484fe', 'white')
      }
  }
  if (preview?.ghost) {
    const center = screen(preview.ghost.pos)
    const r = Math.max(4, preview.ghost.radius * view.unit)
    const palette = massColor(preview.ghost.mass, dark)
    c.save()
    c.globalAlpha = 0.45
    c.beginPath()
    c.arc(center.x, center.y, r, 0, Math.PI * 2)
    c.fillStyle = palette.fill
    c.fill()
    c.setLineDash([4, 3])
    c.lineWidth = 1.6
    c.strokeStyle = palette.edge
    c.stroke()
    c.restore()
  }
  if (preview?.item) {
    c.save()
    c.globalAlpha = preview.item.kind === 'mass' ? 0.85 : 0.7
    element(c, preview.item, frame, preview.item.kind === 'mass')
    c.restore()
  }
  if (preview?.start && preview.item?.kind !== 'mass') dot(c, screen(preview.start), 4, accent)
  if (frame.gravity?.velocityBadge) {
    const { tip, speed, angleDeg } = frame.gravity.velocityBadge
    const p = screen(tip)
    const badge =
      speed < 0.05
        ? frame.t('v = 0 (静止)', 'v = 0 (stationary)')
        : `v = ${speed.toFixed(1)} mm/s · ${angleDeg.toFixed(1)}°`
    c.save()
    c.font = '600 12px ui-monospace, system-ui, sans-serif'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    const w = c.measureText(badge).width + 18
    const bx = clamp(p.x, w / 2 + 8, width - w / 2 - 8)
    const by = clamp(p.y - 24, 18, height - 18)
    c.fillStyle = dark ? '#0f1b2de8' : '#ffffffeb'
    c.strokeStyle = dark ? '#45e5c1aa' : '#088c74aa'
    c.lineWidth = 1.2
    c.beginPath()
    c.roundRect(bx - w / 2, by - 13, w, 26, 7)
    c.fill()
    c.stroke()
    c.fillStyle = dark ? '#7ef7dc' : '#066d5a'
    c.fillText(badge, bx, by)
    c.restore()
  }
  if (preview?.box) {
    const [a, b] = preview.box.map(screen)
    c.fillStyle = '#418eff28'
    c.strokeStyle = accent
    c.lineWidth = 1
    c.fillRect(a.x, a.y, b.x - a.x, b.y - a.y)
    c.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y)
  }
  c.restore()
}
