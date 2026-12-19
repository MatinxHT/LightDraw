// SPDX-License-Identifier: GPL-3.0-only

import { expect, it } from 'vitest'
import { example } from '../src/scene/examples'
import { zh } from '../src/i18n/catalog'
import { bounds, fit, hit, primary, projection, selectionFor, zoomAt } from '../src/canvas/geometry'
import { commit, dirty, step, workspace } from '../src/scene/history'
import {
  distance,
  makeItem,
  modes,
  origin,
  point,
  removeItems,
  resized,
  transform,
  type Scene,
} from '../src/scene/model'

it('tracks saved content, no-ops, history cap, and invalidates the old redo branch', () => {
  const scene = example('optical', 0, zh)
  let doc = workspace('optical', scene)
  expect(commit(doc, structuredClone(scene))).toBe(doc)
  for (let n = 1; n <= 107; n++) doc = commit(doc, { ...scene, name: String(n) })
  expect(doc.past).toHaveLength(100)
  expect(doc.past[0].name).toBe('7')
  doc = { ...doc, saved: doc.scene }
  expect(dirty(doc)).toBe(false)
  doc = step(doc)
  expect(dirty(doc)).toBe(true)
  expect(dirty(step(doc, true))).toBe(false)
  doc = commit(doc, { ...doc.scene, name: '107' })
  expect(dirty(doc)).toBe(false)
  expect(doc.future).toHaveLength(0)
  expect(step(doc, true)).toBe(doc)
})

it('preserves composition, angle, and distances in a rigid group transform', () => {
  const scene = example('optical', 0, zh)
  const ids = scene.items.map((i) => i.id)
  scene.groups = [{ id: 'test', name: 'pair', memberIds: ids, primaryMemberId: ids[1] }]
  const selected = selectionFor(scene, ids[2])
  const { pivot } = primary(scene, selected)
  expect(pivot).toEqual(point(-105, 0))
  const moved = transform(scene, selected, pivot, point(20, -5), 90)
  expect(origin(moved.items[1])).toEqual(point(-85, -5))
  expect(origin(moved.items[0]).y).toBeCloseTo(-255)
  expect(moved.items[0].angle).toBe(90)
  expect(moved.items[0].composite).toBe(true)
  const removed = removeItems(moved, [ids[1]])
  expect(removed.groups[0].primaryMemberId).toBe(ids[0])
  expect(removeItems(removed, [ids[2]]).groups).toHaveLength(0)
})

it('resizes around the line midpoint or fixed curved mirror vertex', () => {
  const i = makeItem('mirror', point(-3, -4), point(3, 4))
  const resizedLine = resized(i, 20)
  expect(distance(resizedLine.a, resizedLine.b)).toBeCloseTo(20)
  expect(origin(resizedLine)).toEqual(point(0, 0))
  const mirror = { ...makeItem('concaveMirror', point(0, 0), point(100, 0)), arc: 120 }
  const scene: Scene = { name: '', items: [mirror], groups: [] }
  expect(hit(scene, point(0, 0), 1)).toBe(mirror)
  expect(hit(scene, point(200, 0), 1)).toBeUndefined()
  expect(resized(mirror, 500).a).toEqual(mirror.a)
})
it('keeps the point under the cursor fixed in every coordinate system', () => {
  const size = { width: 900, height: 610 }
  for (const mode of modes) {
    const doc = example(mode, 0, zh)
    const view = fit(doc, size)
    const p = point(35, 45)
    const before = projection(size, view, mode)
    const after = projection(size, zoomAt(size, view, mode, p, 1.7), mode)
    expect(distance(after.world(p), before.world(p))).toBeLessThan(1e-9)
    expect(distance(after.screen(after.world(p)), p)).toBeLessThan(1e-9)
  }
})

it('uses the entire glass footprint for picking and bounds while keeping enclosed sources accessible', () => {
  const source = makeItem('pointSource', point(0, 0))
  const slab = makeItem('slab', point(-200, 0), point(200, 0))
  const scene = { name: '', items: [source, slab], groups: [] }
  expect(hit(scene, point(0, 0), 1)).toBe(source)
  expect(hit(scene, point(50, 30), 1)).toBe(slab)
  expect(hit(scene, point(50, 55), 1)).toBeUndefined()
  expect(bounds(slab)).toEqual({ left: -200, right: 200, top: -40, bottom: 40 })
  const prism = makeItem('prism', point(0, 0), point(0, -100))
  const moved = transform({ ...scene, items: [prism] }, [prism.id], point(0, 0), point(0, 0), 90)
  expect(bounds(moved.items[0]).right).toBeCloseTo(100)
  expect(hit(moved, point(30, 0), 1)).toBe(moved.items[0])
  expect(hit(moved, point(80, 70), 1)).toBeUndefined()
})
