// SPDX-License-Identifier: GPL-3.0-only

import {
  CIRCUIT_GRID,
  add,
  distance,
  isCircuitComponent,
  isCircuitWire,
  point,
  snapCircuit,
  sub,
  transform,
  type Item,
  type Point,
  type Scene,
} from '../scene/model'
import {
  componentPins,
  orthogonalRoute,
  pointToSegmentDistance,
  rotateLocalPoint,
  simplifyPolyline,
  wirePolyline,
  type PinInfo,
} from '../simulation/circuit'

export type PinMatch = { itemId: string; pin: PinInfo }

export function findNearestPin(scene: Scene, p: Point, unit: number): PinMatch | undefined {
  const maxDist = Math.max(8, 15 / Math.max(0.2, unit))
  let best: PinMatch | undefined
  let bestDist = maxDist
  for (const item of scene.items) {
    if (!isCircuitComponent(item.kind)) continue
    for (const pin of componentPins(item)) {
      const d = distance(pin.world, p)
      if (d < bestDist) {
        bestDist = d
        best = { itemId: item.id, pin }
      }
    }
  }
  return best
}

export function findNearestWirePoint(
  scene: Scene,
  p: Point,
  unit: number,
): { point: Point; wireId: string } | undefined {
  const maxDist = Math.max(6, 10 / Math.max(0.2, unit))
  let best: { point: Point; wireId: string } | undefined
  let bestDist = maxDist
  for (const item of scene.items) {
    if (!isCircuitWire(item.kind)) continue
    const pts = wirePolyline(item)
    for (let k = 0; k < pts.length - 1; k++) {
      const a = pts[k]
      const b = pts[k + 1]
      const { dist, t } = pointToSegmentDistance(p, a, b)
      if (dist < bestDist) {
        bestDist = dist
        // Snap projection along horizontal/vertical wire to circuit grid
        const raw = point(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)
        const snapped =
          Math.abs(a.x - b.x) < 1
            ? point(a.x, Math.round(raw.y / CIRCUIT_GRID) * CIRCUIT_GRID)
            : Math.abs(a.y - b.y) < 1
              ? point(Math.round(raw.x / CIRCUIT_GRID) * CIRCUIT_GRID, a.y)
              : snapCircuit(raw)
        // Clamp inside segment bounds
        const minX = Math.min(a.x, b.x)
        const maxX = Math.max(a.x, b.x)
        const minY = Math.min(a.y, b.y)
        const maxY = Math.max(a.y, b.y)
        best = {
          wireId: item.id,
          point: point(
            Math.max(minX, Math.min(maxX, snapped.x)),
            Math.max(minY, Math.min(maxY, snapped.y)),
          ),
        }
      }
    }
  }
  return best
}

export function moveCircuitSelection(scene: Scene, ids: string[], rawDelta: Point): Scene {
  const delta = point(
    Math.round(rawDelta.x / CIRCUIT_GRID) * CIRCUIT_GRID,
    Math.round(rawDelta.y / CIRCUIT_GRID) * CIRCUIT_GRID,
  )
  if (delta.x === 0 && delta.y === 0) return scene

  const selectedSet = new Set(ids)
  // Collect pin positions of selected moving components BEFORE move
  const movingPins: Point[] = []
  for (const item of scene.items) {
    if (selectedSet.has(item.id) && isCircuitComponent(item.kind)) {
      for (const pin of componentPins(item)) movingPins.push(pin.world)
    }
  }

  const movedBase = transform(scene, ids, point(0, 0), delta)
  if (!movingPins.length) return movedBase

  const touchesMovingPin = (p: Point) => movingPins.some((mp) => distance(mp, p) <= 3.5)

  // Rubber-band unselected wires whose endpoints are attached to a moving component pin
  const items = movedBase.items.map((item) => {
    if (selectedSet.has(item.id) || !isCircuitWire(item.kind)) return item
    const moveStart = touchesMovingPin(item.a)
    const moveEnd = touchesMovingPin(item.b)
    if (!moveStart && !moveEnd) return item
    if (moveStart && moveEnd) {
      return {
        ...item,
        a: add(item.a, delta),
        b: add(item.b, delta),
        circuit: {
          ...item.circuit,
          wirePoints: (item.circuit?.wirePoints ?? []).map((wp) => add(wp, delta)),
        },
      }
    }
    const newA = moveStart ? add(item.a, delta) : item.a
    const newB = moveEnd ? add(item.b, delta) : item.b
    const mids = item.circuit?.wirePoints ?? []
    let nextPts: Point[]
    if (mids.length === 0) {
      nextPts = [newA, ...orthogonalRoute(newA, newB, false), newB]
    } else if (moveStart) {
      const anchor = mids[0]
      nextPts = [newA, ...orthogonalRoute(newA, anchor, false), ...mids, newB]
    } else {
      const anchor = mids[mids.length - 1]
      nextPts = [newA, ...mids, ...orthogonalRoute(anchor, newB, false), newB]
    }
    const simplified = simplifyPolyline(nextPts)
    return {
      ...item,
      a: simplified[0],
      b: simplified[simplified.length - 1],
      circuit: {
        ...item.circuit,
        wirePoints: simplified.slice(1, -1),
      },
    }
  })

  return { ...movedBase, items }
}

export function toggleSwitchItem(scene: Scene, itemId: string): Scene | null {
  const target = scene.items.find((i) => i.id === itemId)
  if (!target) return null
  if (target.kind === 'switchSpst') {
    const closed = !(target.circuit?.closed ?? true)
    return {
      ...scene,
      items: scene.items.map((i) =>
        i.id === itemId ? { ...i, circuit: { ...i.circuit, closed } } : i,
      ),
    }
  }
  if (target.kind === 'switchSpdt') {
    const throwIndex: 0 | 1 = (target.circuit?.throwIndex ?? 0) === 0 ? 1 : 0
    return {
      ...scene,
      items: scene.items.map((i) =>
        i.id === itemId ? { ...i, circuit: { ...i.circuit, throwIndex } } : i,
      ),
    }
  }
  return null
}

export function wiperFromWorld(item: Item, worldPt: Point): number {
  const local = rotateLocalPoint(sub(worldPt, item.a), -item.angle)
  const raw = (local.x + 22) / 44
  return Math.round(Math.max(0, Math.min(1, raw)) * 100) / 100
}
