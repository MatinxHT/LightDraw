// SPDX-License-Identifier: GPL-3.0-only

import { expect, it } from 'vitest'
import { makeItem, point } from '../src/scene/model'
import { parseScene, serializeScene } from '../src/scene/scene'
import {
  advanceSimulation,
  applyBodiesToItems,
  bodiesFromItems,
  computeTelemetry,
  createSimulationState,
  GRAVITY_G,
  GRAVITY_WARN_FACTOR,
  gravityCullBounds,
  removeBodiesById,
  stepBodies,
} from '../src/simulation/gravity'

it('obeys Newton second/third laws and conserves total momentum in gravitational orbits', () => {
  const a = { ...makeItem('mass', point(-130, 0)), radius: 20, mass: 600, vx: 0, vy: 70 }
  const b = { ...makeItem('mass', point(130, 0)), radius: 15, mass: 300, vx: 0, vy: -90 }
  const bodies = bodiesFromItems([a, b])

  // Newton's 3rd law and 2nd law at t = 0
  expect(bodies[0].fx + bodies[1].fx).toBeCloseTo(0, 9)
  expect(bodies[0].fy + bodies[1].fy).toBeCloseTo(0, 9)
  const expectedForce = (GRAVITY_G * 600 * 300) / (260 * 260)
  expect(bodies[0].fx).toBeCloseTo(expectedForce, 6)
  expect(bodies[0].ax).toBeCloseTo(expectedForce / 600, 6)
  expect(bodies[1].ax).toBeCloseTo(-expectedForce / 300, 6)

  const before = computeTelemetry(bodies, 0, 0)
  for (let i = 0; i < 120; i++) stepBodies(bodies, 0.02, 1, 8)
  const after = computeTelemetry(bodies, 2.4, 0)

  expect(after.px).toBeCloseTo(before.px, 6)
  expect(after.py).toBeCloseTo(before.py, 6)
  expect(
    Math.abs(after.totalEnergy - before.totalEnergy) / Math.abs(before.totalEnergy),
  ).toBeLessThan(1e-3)
})

it('conserves momentum and kinetic energy in elastic collisions and momentum in inelastic ones', () => {
  // Elastic head-on collision of equal masses (G = 0 to isolate impulse transfer)
  const elastic = bodiesFromItems([
    { ...makeItem('mass', point(-30, 0)), radius: 20, mass: 20, vx: 100, vy: 0 },
    { ...makeItem('mass', point(30, 0)), radius: 20, mass: 20, vx: 0, vy: 0 },
  ])
  const eBefore = computeTelemetry(elastic, 0, 0, 0)
  let hits = 0
  for (let i = 0; i < 40; i++) hits += stepBodies(elastic, 0.02, 1, 8, 0)
  const eAfter = computeTelemetry(elastic, 0.8, hits, 0)
  expect(hits).toBeGreaterThan(0)
  expect(elastic[0].vx).toBeCloseTo(0, 5)
  expect(elastic[1].vx).toBeCloseTo(100, 5)
  expect(eAfter.px).toBeCloseTo(eBefore.px, 6)
  expect(eAfter.kineticEnergy).toBeCloseTo(eBefore.kineticEnergy, 5)

  // Completely inelastic head-on collision of unequal masses
  const inelastic = bodiesFromItems([
    { ...makeItem('mass', point(-30, 0)), radius: 20, mass: 30, vx: 100, vy: 0 },
    { ...makeItem('mass', point(30, 0)), radius: 20, mass: 10, vx: -20, vy: 0 },
  ])
  for (let i = 0; i < 40; i++) stepBodies(inelastic, 0.02, 0, 8, 0)
  const expectedV = (30 * 100 + 10 * -20) / (30 + 10)
  expect(inelastic[0].vx).toBeCloseTo(expectedV, 5)
  expect(inelastic[1].vx).toBeCloseTo(expectedV, 5)
})

it('round-trips gravitational scenes with mass, radius, position, and initial velocity', () => {
  const scene = {
    name: 'Gravity Test',
    items: [
      {
        ...makeItem('mass', point(-100, 25)),
        name: 'Star',
        radius: 32,
        mass: 1200,
        vx: 12.5,
        vy: -34.25,
      },
    ],
    groups: [],
  }
  const json = serializeScene(scene, 'gravitational')
  const parsed = parseScene(json, 'gravitational')
  expect(parsed.name).toBe('Gravity Test')
  expect(parsed.items).toHaveLength(1)
  expect(parsed.items[0]).toMatchObject({
    kind: 'mass',
    name: 'Star',
    a: point(-100, 25),
    radius: 32,
    mass: 1200,
    vx: 12.5,
    vy: -34.25,
  })
})

it('warns once past 250% bounds and deletes past 500% bounds', () => {
  const stay = { ...makeItem('mass', point(0, 0)), radius: 20, mass: 10, vx: 0, vy: 0 }
  const escape = { ...makeItem('mass', point(1050, 0)), radius: 20, mass: 10, vx: 400, vy: 0 }
  const items = [stay, escape]
  const state = createSimulationState(items)
  // 900x610 viewport at unit = 1 centered at (0,0):
  // 250% warn bounds => x in [-1125, 1125], 500% cull bounds => x in [-2250, 2250]
  const warnBounds = gravityCullBounds(point(0, 0), 900, 610, 1, GRAVITY_WARN_FACTOR)
  const cullBounds = gravityCullBounds(point(0, 0), 900, 610, 1)
  expect(warnBounds).toEqual({ minX: -1125, maxX: 1125, minY: -762.5, maxY: 762.5 })
  expect(cullBounds).toEqual({ minX: -2250, maxX: 2250, minY: -1525, maxY: 1525 })

  // Still inside 250% after 0.1s (x ~ 1090, edge 1070 <= 1125)
  expect(advanceSimulation(state, 0.1, 1, cullBounds, warnBounds)).toEqual({
    removed: [],
    warned: [],
  })

  // Past 250% (x > 1145) after another 0.2s -> warns once, not removed
  expect(advanceSimulation(state, 0.2, 1, cullBounds, warnBounds)).toEqual({
    removed: [],
    warned: [escape.id],
  })
  expect(state.bodies).toHaveLength(2)

  // Continuing past 250% does not re-trigger warning on subsequent steps
  expect(advanceSimulation(state, 0.2, 1, cullBounds, warnBounds)).toEqual({
    removed: [],
    warned: [],
  })

  // Flying past 500% (x > 2270) -> removed cleanly
  let removed: string[] = []
  for (let k = 0; k < 8; k++) {
    const step = advanceSimulation(state, 0.4, 1, cullBounds, warnBounds)
    if (step.removed.length) {
      removed = step.removed
      break
    }
  }
  expect(removed).toEqual([escape.id])
  expect(state.bodies).toHaveLength(1)
  expect(state.bodies[0].id).toBe(stay.id)
  expect(state.trails.has(escape.id)).toBe(false)
  expect(state.warnedIds.has(escape.id)).toBe(false)
  expect(applyBodiesToItems(items, state.bodies).map((i) => i.id)).toEqual([stay.id])

  // Manual deletion helper also works cleanly
  expect(removeBodiesById(state, [stay.id])).toEqual([stay.id])
  expect(state.bodies).toHaveLength(0)
})
