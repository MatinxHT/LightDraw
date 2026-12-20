// SPDX-License-Identifier: GPL-3.0-only

import {
  add,
  angle,
  distance,
  isArc,
  isCircuitComponent,
  isCircuitWire,
  isDisk,
  isLine,
  isMass,
  isPoint,
  origin,
  point,
  polar,
  rad,
  scale,
  sub,
  type Item,
  type Mode,
  type Point,
  type Scene,
} from '../scene/model'
import { componentPins, rotateLocalPoint, wirePolyline } from '../simulation/circuit'
import type { View } from '../scene/history'

export type Size = { width: number; height: number }
export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))
export function projection({ width, height }: Size, view: View, mode: Mode) {
  const unit = Math.min(width / 900, height / 610) * view.zoom
  const sign = mode === 'optical' || mode === 'circuit' ? 1 : -1
  const x = width / 2 - view.center.x * unit,
    y = height / 2 - view.center.y * sign * unit
  return {
    unit,
    sign,
    width,
    height,
    x,
    y,
    screen: (p: Point) => point(x + p.x * unit, y + p.y * unit * sign),
    world: (p: Point) => point((p.x - x) / unit, (sign * (p.y - y)) / unit),
  }
}
export type Projection = ReturnType<typeof projection>

export function zoomAt(size: Size, view: View, mode: Mode, cursor: Point, factor: number): View {
  const focus = projection(size, view, mode).world(cursor)
  const zoom = clamp(view.zoom * factor, 0.1, 12)
  return { zoom, center: sub(focus, scale(sub(focus, view.center), view.zoom / zoom)) }
}

export function arcAngles(i: Item) {
  const start = angle(i.b, i.a),
    half = clamp(Math.abs(i.arc), 1, 359.9) / 2
  return { start, half }
}

export function loopEnds(i: Item) {
  const offset = polar(i.angle, i.radius)
  return [sub(i.a, offset), add(i.a, offset)]
}

function segmentDistance(p: Point, a: Point, b: Point) {
  const v = sub(b, a),
    d = sub(p, a)
  const t = clamp((v.x * d.x + v.y * d.y) / (v.x * v.x + v.y * v.y || 1), 0, 1)
  return distance(p, add(a, scale(v, t)))
}

// Same winding and dimensions as the glass boundaries in optics.rs.
export function glassVertices(i: Item) {
  if (i.kind === 'prism')
    return [0, 120, 240].map((deg) => add(i.a, polar(i.angle + deg, i.radius)))
  const offset = polar(angle(i.a, i.b) + 90, i.thickness / 2)
  return [sub(i.a, offset), sub(i.b, offset), add(i.b, offset), add(i.a, offset)]
}

function itemDistance(i: Item, p: Point) {
  if (isCircuitWire(i.kind)) {
    const pts = wirePolyline(i)
    let best = Infinity
    for (let k = 0; k < pts.length - 1; k++) {
      best = Math.min(best, segmentDistance(p, pts[k], pts[k + 1]))
    }
    return best
  }
  if (isCircuitComponent(i.kind)) {
    const local = rotateLocalPoint(sub(p, i.a), -i.angle)
    const minX = i.kind === 'ground' ? -18 : i.kind === 'bridgeRectifier' ? -54 : -34
    const maxX = i.kind === 'ground' ? 18 : i.kind === 'bridgeRectifier' ? 54 : 34
    const minY =
      i.kind === 'rheostat'
        ? -36
        : i.kind === 'ground'
          ? -4
          : i.kind === 'bridgeRectifier'
            ? -54
            : -24
    const maxY = i.kind === 'ground' ? 28 : i.kind === 'bridgeRectifier' ? 54 : 24
    const dx = Math.max(minX - local.x, 0, local.x - maxX)
    const dy = Math.max(minY - local.y, 0, local.y - maxY)
    return Math.hypot(dx, dy)
  }
  if (isMass(i.kind)) return Math.max(0, distance(p, i.a) - i.radius)
  if (isDisk(i.kind)) return Math.abs(distance(p, i.a) - i.radius)
  if (i.kind === 'slab' || i.kind === 'prism') {
    const v = glassVertices(i)
    return Math.min(...v.map((a, k) => segmentDistance(p, a, v[(k + 1) % v.length])))
  }
  if (isPoint(i.kind)) return distance(p, i.a)
  if (isLine(i.kind)) return segmentDistance(p, i.a, i.b)
  if (i.kind === 'verticalLoop') {
    const [a, b] = loopEnds(i)
    return segmentDistance(p, a, b)
  }
  if (i.kind === 'loop') return Math.min(distance(p, i.a), Math.abs(distance(p, i.a) - i.radius))
  const { start, half } = arcAngles(i)
  const delta = (angle(i.b, p) - start) * rad
  const closest = start + clamp(Math.atan2(Math.sin(delta), Math.cos(delta)) / rad, -half, half)
  return distance(p, add(i.b, polar(closest, distance(i.a, i.b))))
}

export function hit(scene: Scene, p: Point, unit: number) {
  // In circuit mode, prefer hitting components over wires that overlap their pins.
  const circuitComp = scene.items.findLast(
    (i) => isCircuitComponent(i.kind) && itemDistance(i, p) * unit < 10,
  )
  if (circuitComp) return circuitComp
  // An element inside glass stays selectable even if the glass was added last.
  const edge = scene.items.findLast(
    (i) =>
      !isCircuitComponent(i.kind) &&
      itemDistance(i, p) * unit <
        (isCircuitWire(i.kind) ? 9 : isPoint(i.kind) ? 16 : i.kind.endsWith('Lens') ? 14 : 10),
  )
  return (
    edge ??
    scene.items.findLast((i) => {
      if (isDisk(i.kind)) return distance(p, i.a) < i.radius
      if (i.kind !== 'prism' && i.kind !== 'slab') return false
      const v = glassVertices(i)
      return v.every((a, k) => {
        const d = sub(v[(k + 1) % v.length], a)
        return d.x * (p.y - a.y) >= d.y * (p.x - a.x)
      })
    })
  )
}

export function bounds(i: Item) {
  let points = [i.a]
  if (isCircuitWire(i.kind)) points = wirePolyline(i)
  else if (isCircuitComponent(i.kind)) {
    const pins = componentPins(i).map((pin) => pin.world)
    points = [...pins, add(i.a, point(-36, -32)), add(i.a, point(36, 32))]
  }
  if (isLine(i.kind)) points.push(i.b)
  if (i.kind === 'verticalLoop') points = loopEnds(i)
  if (i.kind === 'slab' || i.kind === 'prism') points = glassVertices(i)
  if (i.kind === 'loop' || isDisk(i.kind) || isMass(i.kind))
    points = [sub(i.a, point(i.radius, i.radius)), add(i.a, point(i.radius, i.radius))]
  if (isArc(i.kind)) {
    const { start, half } = arcAngles(i)
    const angles = [start - half, start + half]
    for (let n = Math.ceil((start - half) / 90) * 90; n < start + half; n += 90) angles.push(n)
    points = angles.map((deg) => add(i.b, polar(deg, distance(i.a, i.b))))
  }
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y)
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  }
}

export function fit(scene: Scene, size: Size): View {
  if (!scene.items.length) return { center: point(0, 0), zoom: 1 }
  let x1 = Infinity,
    x2 = -Infinity,
    y1 = Infinity,
    y2 = -Infinity
  for (const item of scene.items) {
    const b = bounds(item)
    x1 = Math.min(x1, b.left)
    x2 = Math.max(x2, b.right)
    y1 = Math.min(y1, b.top)
    y2 = Math.max(y2, b.bottom)
  }
  const unit = Math.min(size.width / 900, size.height / 610)
  const zoom = clamp(
    (0.78 * Math.min(size.width / Math.max(1, x2 - x1), size.height / Math.max(1, y2 - y1))) / unit,
    0.1,
    2,
  )
  return { center: point((x1 + x2) / 2, (y1 + y2) / 2), zoom }
}

export function selectionFor(scene: Scene, id: string) {
  const group = scene.groups.find((g) => g.memberIds.includes(id))
  return group ? [id, ...group.memberIds.filter((m) => m !== id)] : [id]
}

export function primary(scene: Scene, selection: string[]) {
  const ids = new Set(selection)
  const group = scene.groups.find(
    (g) => g.memberIds.length === selection.length && g.memberIds.every((id) => ids.has(id)),
  )
  const item = scene.items.find((i) => i.id === (group?.primaryMemberId ?? selection[0]))
  return { item, group, pivot: item ? origin(item) : point(0, 0) }
}
