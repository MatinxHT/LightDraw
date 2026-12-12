// SPDX-License-Identifier: GPL-3.0-only

import { densitySettings, point, type Mode, type Scene, type Tool, type Point } from './model'

export type View = { center: Point; zoom: number }
export const defaultView: View = { center: point(0, 0), zoom: 1 }

export type Workspace = {
  scene: Scene
  saved: Scene
  past: Scene[]
  future: Scene[]
  selection: string[]
  view: View
  density: number
  tool: Tool
}

export function workspace(mode: Mode, scene: Scene): Workspace {
  return {
    scene,
    saved: scene,
    past: [],
    future: [],
    view: defaultView,
    density: densitySettings[mode].initial,
    tool: 'select',
    selection: scene.items.length
      ? [scene.items[mode === 'optical' && scene.items.length > 1 ? 1 : 0].id]
      : [],
  }
}

function same(a: Scene, b: Scene) {
  return (
    a === b ||
    (a.name === b.name &&
      a.items.length === b.items.length &&
      a.groups.length === b.groups.length &&
      a.items.every(
        (item, index) =>
          item === b.items[index] || JSON.stringify(item) === JSON.stringify(b.items[index]),
      ) &&
      (a.groups === b.groups || JSON.stringify(a.groups) === JSON.stringify(b.groups)))
  )
}

export const dirty = (doc: Workspace) => !same(doc.scene, doc.saved)

export function commit(doc: Workspace, scene: Scene, selection = doc.selection): Workspace {
  if (same(doc.scene, scene)) return doc
  return { ...doc, past: [...doc.past.slice(-99), doc.scene], scene, future: [], selection }
}

export function step(doc: Workspace, redo = false): Workspace {
  const source = redo ? doc.future : doc.past
  const scene = source.at(-1)
  if (!scene) return doc
  const ids = new Set(scene.items.map((i) => i.id))
  return {
    ...doc,
    scene,
    selection: doc.selection.filter((id) => ids.has(id)),
    tool: 'select',
    past: redo ? [...doc.past, doc.scene] : doc.past.slice(0, -1),
    future: redo ? doc.future.slice(0, -1) : [...doc.future, doc.scene],
  }
}
