// SPDX-License-Identifier: GPL-3.0-only

import { add, distance, point, scale, sub, type Item, type Point } from '../scene/model'

// Gravitational constant in scene units: mm^3 / (kg * s^2).
// Chosen so 100-1500 kg bodies orbit smoothly over a 900x610 mm canvas in ~6-12 s.
export const GRAVITY_G = 4000

// Visual arrow scale in seconds: 100 mm/s renders as 75 mm on the canvas.
export const VELOCITY_ARROW_SCALE = 0.75

export type GravityBody = {
  id: string
  x: number
  y: number
  vx: number
  vy: number
  mass: number
  radius: number
  fx: number
  fy: number
  ax: number
  ay: number
}

export type GravityTelemetry = {
  time: number
  px: number
  py: number
  momentum: number
  kineticEnergy: number
  potentialEnergy: number
  totalEnergy: number
  collisions: number
}

export type GravitySimulationState = {
  bodies: GravityBody[]
  trails: Map<string, Point[]>
  warnedIds: Set<string>
  time: number
  collisions: number
}

export type GravityStepReport = {
  removed: string[]
  warned: string[]
}

export type GravityBounds = {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

// Bounding boxes spanning 250% (warn & pause) and 500% (auto-delete) of the current canvas.
export const GRAVITY_WARN_FACTOR = 2.5
export const GRAVITY_CULL_FACTOR = 5

export function gravityCullBounds(
  center: Point,
  canvasWidth: number,
  canvasHeight: number,
  unit: number,
  factor = GRAVITY_CULL_FACTOR,
): GravityBounds {
  const safeUnit = Math.max(unit, 1e-6)
  const halfWidth = (canvasWidth / safeUnit) * 0.5 * factor
  const halfHeight = (canvasHeight / safeUnit) * 0.5 * factor
  return {
    minX: center.x - halfWidth,
    maxX: center.x + halfWidth,
    minY: center.y - halfHeight,
    maxY: center.y + halfHeight,
  }
}

export function isBodyOutsideBounds(body: GravityBody, bounds: GravityBounds): boolean {
  return (
    body.x + body.radius < bounds.minX ||
    body.x - body.radius > bounds.maxX ||
    body.y + body.radius < bounds.minY ||
    body.y - body.radius > bounds.maxY
  )
}

export function pruneOutOfBounds(state: GravitySimulationState, bounds: GravityBounds): string[] {
  const removed: string[] = []
  let kept = 0
  for (let i = 0; i < state.bodies.length; i++) {
    const body = state.bodies[i]
    if (isBodyOutsideBounds(body, bounds)) {
      removed.push(body.id)
      state.trails.delete(body.id)
      state.warnedIds.delete(body.id)
    } else {
      state.bodies[kept++] = body
    }
  }
  if (removed.length > 0) {
    state.bodies.length = kept
    computeForces(state.bodies)
  }
  return removed
}

export function removeBodiesById(state: GravitySimulationState, ids: Iterable<string>): string[] {
  const target = new Set(ids)
  const removed: string[] = []
  let kept = 0
  for (let i = 0; i < state.bodies.length; i++) {
    const body = state.bodies[i]
    if (target.has(body.id)) {
      removed.push(body.id)
      state.trails.delete(body.id)
      state.warnedIds.delete(body.id)
    } else {
      state.bodies[kept++] = body
    }
  }
  if (removed.length > 0) {
    state.bodies.length = kept
    computeForces(state.bodies)
  }
  return removed
}

export function checkWarningBounds(state: GravitySimulationState, bounds: GravityBounds): string[] {
  const newlyWarned: string[] = []
  for (const body of state.bodies) {
    if (isBodyOutsideBounds(body, bounds)) {
      if (!state.warnedIds.has(body.id)) {
        state.warnedIds.add(body.id)
        newlyWarned.push(body.id)
      }
    } else {
      state.warnedIds.delete(body.id)
    }
  }
  return newlyWarned
}

export function velocityTip(item: Item): Point {
  return point(item.a.x + item.vx * VELOCITY_ARROW_SCALE, item.a.y + item.vy * VELOCITY_ARROW_SCALE)
}

export function velocityFromTip(center: Point, tip: Point): Point {
  return scale(sub(tip, center), 1 / VELOCITY_ARROW_SCALE)
}

export function velocityHandlePoint(item: Item, unit: number): Point {
  const speed = Math.hypot(item.vx, item.vy)
  if (speed * VELOCITY_ARROW_SCALE * unit >= 8) return velocityTip(item)
  return add(item.a, point(item.radius + 26 / Math.max(unit, 0.05), 0))
}

export function bodiesFromItems(items: Item[]): GravityBody[] {
  const bodies = items
    .filter((i) => i.kind === 'mass')
    .map((i) => ({
      id: i.id,
      x: i.a.x,
      y: i.a.y,
      vx: i.vx,
      vy: i.vy,
      mass: Math.max(1e-4, i.mass),
      radius: Math.max(1, i.radius),
      fx: 0,
      fy: 0,
      ax: 0,
      ay: 0,
    }))
  computeForces(bodies)
  return bodies
}

export function applyBodiesToItems(items: Item[], bodies: GravityBody[]): Item[] {
  const byId = new Map(bodies.map((b) => [b.id, b]))
  const next: Item[] = []
  for (const item of items) {
    if (item.kind !== 'mass') {
      next.push(item)
      continue
    }
    const body = byId.get(item.id)
    if (!body) continue
    const nextPos = point(body.x, body.y)
    next.push({
      ...item,
      a: nextPos,
      b: nextPos,
      vx: body.vx,
      vy: body.vy,
    })
  }
  return next
}

export function createSimulationState(items: Item[]): GravitySimulationState {
  const bodies = bodiesFromItems(items)
  const trails = new Map<string, Point[]>()
  for (const b of bodies) trails.set(b.id, [point(b.x, b.y)])
  return { bodies, trails, warnedIds: new Set(), time: 0, collisions: 0 }
}

// Pairwise Newtonian gravity obeying Newton's 2nd and 3rd laws (F_ij = -F_ji).
export function computeForces(bodies: GravityBody[], g = GRAVITY_G): void {
  const n = bodies.length
  for (let i = 0; i < n; i++) {
    bodies[i].fx = 0
    bodies[i].fy = 0
  }
  for (let i = 0; i < n; i++) {
    const bi = bodies[i]
    for (let j = i + 1; j < n; j++) {
      const bj = bodies[j]
      const dx = bj.x - bi.x
      const dy = bj.y - bi.y
      const distSq = dx * dx + dy * dy
      const dist = Math.sqrt(distSq)
      if (dist <= 1e-9) continue
      const minR = bi.radius + bj.radius
      const effDist = Math.max(dist, minR)
      const force = (g * bi.mass * bj.mass) / (effDist * effDist)
      const fx = (force * dx) / dist
      const fy = (force * dy) / dist
      bi.fx += fx
      bi.fy += fy
      bj.fx -= fx
      bj.fy -= fy
    }
  }
  for (let i = 0; i < n; i++) {
    const b = bodies[i]
    b.ax = b.fx / b.mass
    b.ay = b.fy / b.mass
  }
}

// Resolve pairwise circle collisions with exact linear momentum conservation.
// Restitution e = 1: elastic collision (conserves momentum and kinetic energy).
// Restitution e = 0: inelastic normal collision (conserves momentum).
export function resolveCollisions(bodies: GravityBody[], restitution: number): number {
  const n = bodies.length
  let hits = 0
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < n; i++) {
      const a = bodies[i]
      for (let j = i + 1; j < n; j++) {
        const b = bodies[j]
        const dx = b.x - a.x
        const dy = b.y - a.y
        const minDist = a.radius + b.radius
        const distSq = dx * dx + dy * dy
        if (distSq >= minDist * minDist) continue

        const dist = Math.sqrt(distSq)
        const nx = dist > 1e-9 ? dx / dist : 1
        const ny = dist > 1e-9 ? dy / dist : 0
        const invMa = 1 / a.mass
        const invMb = 1 / b.mass
        const invSum = invMa + invMb

        // Separate overlap weighted by inverse mass so the center of mass does not shift.
        const overlap = minDist - dist
        if (overlap > 0) {
          const shift = overlap / invSum
          a.x -= nx * shift * invMa
          a.y -= ny * shift * invMa
          b.x += nx * shift * invMb
          b.y += ny * shift * invMb
        }

        // Apply normal impulse only when bodies are approaching each other.
        const rvx = b.vx - a.vx
        const rvy = b.vy - a.vy
        const velAlongNormal = rvx * nx + rvy * ny
        if (velAlongNormal < 0) {
          const impulse = (-(1 + restitution) * velAlongNormal) / invSum
          a.vx -= impulse * invMa * nx
          a.vy -= impulse * invMa * ny
          b.vx += impulse * invMb * nx
          b.vy += impulse * invMb * ny
          if (pass === 0) hits++
        }
      }
    }
  }
  return hits
}

// Velocity Verlet integration over dt using substeps for orbital & collision accuracy.
export function stepBodies(
  bodies: GravityBody[],
  dt: number,
  restitution = 1,
  substeps = 8,
  g = GRAVITY_G,
): number {
  if (bodies.length === 0 || dt <= 0) return 0
  const h = dt / substeps
  const halfH2 = 0.5 * h * h
  const halfH = 0.5 * h
  let collisions = 0

  computeForces(bodies, g)
  for (let s = 0; s < substeps; s++) {
    const prevAx = bodies.map((b) => b.ax)
    const prevAy = bodies.map((b) => b.ay)

    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i]
      b.x += b.vx * h + prevAx[i] * halfH2
      b.y += b.vy * h + prevAy[i] * halfH2
    }

    computeForces(bodies, g)

    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i]
      b.vx += (prevAx[i] + b.ax) * halfH
      b.vy += (prevAy[i] + b.ay) * halfH
    }

    collisions += resolveCollisions(bodies, restitution)
  }
  computeForces(bodies, g)
  return collisions
}

export function advanceSimulation(
  state: GravitySimulationState,
  dt: number,
  restitution = 1,
  cullBounds?: GravityBounds,
  warnBounds?: GravityBounds,
  maxTrail = 240,
): GravityStepReport {
  const hits = stepBodies(state.bodies, dt, restitution, 8)
  state.time += dt
  state.collisions += hits
  const removed = cullBounds ? pruneOutOfBounds(state, cullBounds) : []
  const warned = warnBounds ? checkWarningBounds(state, warnBounds) : []
  for (const b of state.bodies) {
    let trail = state.trails.get(b.id)
    if (!trail) {
      trail = []
      state.trails.set(b.id, trail)
    }
    const last = trail.at(-1)
    if (!last || distance(last, b) >= 2.5) {
      trail.push(point(b.x, b.y))
      if (trail.length > maxTrail) trail.shift()
    }
  }
  return { removed, warned }
}

export function predictTrajectories(
  items: Item[],
  restitution = 1,
  bounds?: GravityBounds,
  steps = 180,
  dt = 0.03,
): Map<string, Point[]> {
  const bodies = bodiesFromItems(items)
  const paths = new Map<string, Point[]>()
  for (const b of bodies) paths.set(b.id, [point(b.x, b.y)])
  if (bodies.length === 0) return paths

  // Keep prediction responsive even with many bodies.
  const limitSteps = bodies.length > 24 ? Math.min(steps, 70) : steps
  const substeps = bodies.length > 16 ? 2 : 4

  for (let s = 0; s < limitSteps; s++) {
    stepBodies(bodies, dt, restitution, substeps)
    if (bounds) {
      let kept = 0
      for (let i = 0; i < bodies.length; i++) {
        if (!isBodyOutsideBounds(bodies[i], bounds)) bodies[kept++] = bodies[i]
      }
      bodies.length = kept
      if (kept === 0) break
    }
    for (const b of bodies) {
      const path = paths.get(b.id)!
      const last = path.at(-1)!
      if (distance(last, b) >= 2 || s === limitSteps - 1) {
        path.push(point(b.x, b.y))
      }
    }
  }
  return paths
}

export function computeTelemetry(
  bodies: GravityBody[],
  time: number,
  collisions: number,
  g = GRAVITY_G,
): GravityTelemetry {
  let px = 0
  let py = 0
  let kineticEnergy = 0
  let potentialEnergy = 0

  for (let i = 0; i < bodies.length; i++) {
    const a = bodies[i]
    px += a.mass * a.vx
    py += a.mass * a.vy
    kineticEnergy += 0.5 * a.mass * (a.vx * a.vx + a.vy * a.vy)
    for (let j = i + 1; j < bodies.length; j++) {
      const b = bodies[j]
      const r = Math.max(Math.hypot(b.x - a.x, b.y - a.y), a.radius + b.radius)
      potentialEnergy -= (g * a.mass * b.mass) / r
    }
  }

  return {
    time,
    px,
    py,
    momentum: Math.hypot(px, py),
    kineticEnergy,
    potentialEnergy,
    totalEnergy: kineticEnergy + potentialEnergy,
    collisions,
  }
}

export function gravitationalFieldAt(bodies: GravityBody[], x: number, y: number, g = GRAVITY_G) {
  let gx = 0
  let gy = 0
  for (const b of bodies) {
    const dx = b.x - x
    const dy = b.y - y
    const distSq = dx * dx + dy * dy
    const dist = Math.sqrt(distSq)
    if (dist <= 1e-6) continue
    // Smoothly attenuate inside the uniform sphere (g ~ r / R^3 inside a uniform sphere).
    if (dist < b.radius) {
      const factor = (g * b.mass) / (b.radius * b.radius * b.radius)
      gx += factor * dx
      gy += factor * dy
    } else {
      const invR3 = (g * b.mass) / (distSq * dist)
      gx += invR3 * dx
      gy += invR3 * dy
    }
  }
  return point(gx, gy)
}
