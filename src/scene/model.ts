// SPDX-License-Identifier: GPL-3.0-only

export const modes = ['optical', 'electromagnetic', 'gravitational', 'circuit'] as const
// The order of the first 24 kinds is the numeric ABI in engine/src/lib.rs.
export const circuitKinds = [
  'circuitWire',
  'dcSource',
  'acSource',
  'ground',
  'resistor',
  'rheostat',
  'bulb',
  'thermistor',
  'switchSpst',
  'switchSpdt',
  'capacitor',
  'inductor',
  'diode',
  'bridgeRectifier',
  'transformer',
  'galvanometer',
  'ammeter',
  'voltmeter',
] as const
export type CircuitKind = (typeof circuitKinds)[number]
export const kinds = [
  'pointSource',
  'beam',
  'mirror',
  'splitter',
  'concaveMirror',
  'convexMirror',
  'screen',
  'aperture',
  'grating',
  'concaveGrating',
  'convexLens',
  'concaveLens',
  'charge',
  'plate',
  'wire',
  'verticalWire',
  'loop',
  'verticalLoop',
  'circleGlass',
  'prism',
  'slab',
  'circleBlocker',
  'transmissionGrating',
  'mass',
  ...circuitKinds,
] as const
export type Mode = (typeof modes)[number]

export const densitySettings = {
  optical: { min: 1, max: 1000, initial: 17 },
  electromagnetic: { min: 8, max: 96, initial: 24 },
  gravitational: { min: 10, max: 300, initial: 100 },
  circuit: { min: 1, max: 100, initial: 65 },
} as const satisfies Record<Mode, { min: number; max: number; initial: number }>

export type CircuitData = {
  emf?: number
  internalResistance?: number
  frequency?: number
  phase?: number
  resistance?: number
  wiper?: number
  ratedPower?: number
  temperature?: number
  beta?: number
  closed?: boolean
  throwIndex?: 0 | 1
  capacitance?: number
  initialVoltage?: number
  inductance?: number
  forwardVoltage?: number
  primaryTurns?: number
  secondaryTurns?: number
  fullScaleCurrent?: number
  centerZero?: boolean
  wirePoints?: Point[]
}

export type Kind = (typeof kinds)[number]
export type Tool = Kind | 'whitePoint' | 'whiteBeam' | 'select' | 'pan' | 'delete'
export type Point = { x: number; y: number }
export type Named = { name: string; exampleName?: [string, string] }
export type Item = Named & {
  id: string
  kind: Kind
  a: Point
  b: Point
  composite: boolean
  hidden: boolean
  dispersion: 'none' | 'normal' | 'anomalous'
  level: number
  angle: number
  spread: number
  wavelength: number
  opening: number
  grooves: number
  focal: number
  arc: number
  charge: number
  potential: number
  current: number
  radius: number
  refractiveIndex: number
  thickness: number
  transmission: number
  mass: number
  vx: number
  vy: number
  circuit?: CircuitData
}
export type Group = { id: string; name: string; memberIds: string[]; primaryMemberId: string }
export type Scene = Named & { items: Item[]; groups: Group[] }

const circuitKindSet = new Set<string>(circuitKinds)
export const CIRCUIT_GRID = 20
export const snapCircuit = (p: Point): Point =>
  point(
    Math.round(p.x / CIRCUIT_GRID) * CIRCUIT_GRID,
    Math.round(p.y / CIRCUIT_GRID) * CIRCUIT_GRID,
  )
export const isCircuitKind = (k: Kind): k is CircuitKind => circuitKindSet.has(k)
export const isCircuitWire = (k: Kind) => k === 'circuitWire'
export const isCircuitComponent = (k: Kind) => isCircuitKind(k) && k !== 'circuitWire'

export function defaultCircuitData(kind: CircuitKind): CircuitData {
  switch (kind) {
    case 'circuitWire':
      return { wirePoints: [] }
    case 'dcSource':
      return { emf: 6, internalResistance: 1 }
    case 'acSource':
      return { emf: 12, internalResistance: 0.2, frequency: 2, phase: 0 }
    case 'ground':
      return {}
    case 'resistor':
      return { resistance: 10 }
    case 'rheostat':
      return { resistance: 50, wiper: 0.5 }
    case 'bulb':
      return { resistance: 10, ratedPower: 2 }
    case 'thermistor':
      return { resistance: 100, temperature: 25, beta: 3500 }
    case 'switchSpst':
      return { closed: true }
    case 'switchSpdt':
      return { throwIndex: 0 }
    case 'capacitor':
      return { capacitance: 500, initialVoltage: 0 }
    case 'inductor':
      return { inductance: 500, resistance: 0.5 }
    case 'diode':
      return { forwardVoltage: 0.7, resistance: 0.5 }
    case 'bridgeRectifier':
      return { forwardVoltage: 0.7, resistance: 0.5 }
    case 'transformer':
      return { primaryTurns: 200, secondaryTurns: 100 }
    case 'galvanometer':
      return { fullScaleCurrent: 1, resistance: 100, centerZero: false }
    case 'ammeter':
      return { resistance: 0.01 }
    case 'voltmeter':
      return { resistance: 1e7 }
  }
}

export const point = (x: number, y: number): Point => ({ x, y })
export const add = (p: Point, q: Point) => point(p.x + q.x, p.y + q.y)
export const sub = (p: Point, q: Point) => point(p.x - q.x, p.y - q.y)
export const scale = (p: Point, t: number) => point(p.x * t, p.y * t)
export const distance = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y)
export const rad = Math.PI / 180
export const angle = (a: Point, b: Point) => Math.atan2(b.y - a.y, b.x - a.x) / rad
export const polar = (degrees: number, length: number) =>
  point(Math.cos(degrees * rad) * length, Math.sin(degrees * rad) * length)
export const isArc = (k: Kind) =>
  k === 'concaveMirror' || k === 'convexMirror' || k === 'concaveGrating'
export const isLoop = (k: Kind) => k === 'loop' || k === 'verticalLoop'
export const isGlass = (k: Kind) => k === 'circleGlass' || k === 'prism' || k === 'slab'
export const isDisk = (k: Kind) => k === 'circleGlass' || k === 'circleBlocker'
export const isMass = (k: Kind) => k === 'mass'
export const hasRadius = (k: Kind) => isDisk(k) || k === 'prism' || isLoop(k) || isMass(k)
export const isPoint = (k: Kind) =>
  k === 'pointSource' || k === 'charge' || k === 'verticalWire' || isCircuitComponent(k)
export const isSource = (k: Kind) => k === 'pointSource' || k === 'beam'
export const isLine = (k: Kind) => !isPoint(k) && !isArc(k) && !hasRadius(k) && !isCircuitWire(k)
export const canRotate = (k: Kind) =>
  k !== 'charge' &&
  k !== 'verticalWire' &&
  k !== 'loop' &&
  !isDisk(k) &&
  !isMass(k) &&
  !isCircuitWire(k)
export const origin = (i: Item) =>
  isLine(i.kind) || isCircuitWire(i.kind) ? scale(add(i.a, i.b), 0.5) : i.a
export const orientation = (i: Item) =>
  isLine(i.kind) || isArc(i.kind) ? angle(i.a, i.b) : i.angle
export const handle = (i: Item) =>
  add(
    origin(i),
    polar(orientation(i) + (isLine(i.kind) ? 90 : 0), isCircuitComponent(i.kind) ? 62 : 100),
  )

// crypto.randomUUID is only exposed on secure origins. Keep LAN previews usable.
export function uuid(): string {
  if (crypto.randomUUID) return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  return Array.from(
    bytes,
    (b, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + b.toString(16).padStart(2, '0'),
  ).join('')
}

export function makeItem(kind: Kind, a: Point, b: Point = a): Item {
  const length = distance(a, b)
  const item: Item = {
    id: uuid(),
    name: '',
    kind,
    a,
    b: isDisk(kind) || kind === 'prism' || isMass(kind) || isCircuitComponent(kind) ? a : b,
    angle:
      kind === 'beam'
        ? angle(a, b) + 90
        : kind === 'verticalLoop' || kind === 'prism'
          ? angle(a, b)
          : 0,
    spread: kind === 'beam' ? 0 : 360,
    composite: false,
    hidden: false,
    dispersion: 'none',
    level: 5,
    wavelength: 580,
    opening: isDisk(kind) || kind === 'prism' ? 0 : Math.min(60, length * 0.3),
    grooves: 600,
    focal: 300,
    arc: 180,
    charge: 1,
    potential: 0,
    current: 1,
    radius: isMass(kind) ? 18 : hasRadius(kind) && length > 0 ? length : 80,
    refractiveIndex: 1.5,
    thickness: 80,
    transmission: 0.5,
    mass: 10,
    vx: 0,
    vy: 0,
  }
  if (isCircuitKind(kind)) item.circuit = defaultCircuitData(kind)
  return item
}

type Placement = Exclude<Tool, 'select' | 'pan' | 'delete'>
export const kindOf = (tool: Placement): Kind =>
  tool === 'whiteBeam' ? 'beam' : tool === 'whitePoint' ? 'pointSource' : tool
export function toolItem(tool: Placement, a: Point, b?: Point) {
  const item = makeItem(kindOf(tool), a, b)
  if (tool === 'whiteBeam' || tool === 'whitePoint') {
    item.composite = true
    item.wavelength = 550
  }
  return item
}
export const itemTool = (i: Item): Tool =>
  i.composite ? (i.kind === 'beam' ? 'whiteBeam' : 'whitePoint') : i.kind

export function resized(i: Item, length: number): Item {
  const delta = polar(orientation(i), length)
  if (isArc(i.kind)) return { ...i, b: add(i.a, delta) }
  const mid = origin(i)
  return {
    ...i,
    a: sub(mid, scale(delta, 0.5)),
    b: add(mid, scale(delta, 0.5)),
    opening: i.kind === 'aperture' ? Math.min(length, i.opening) : i.opening,
  }
}

export function transform(
  scene: Scene,
  ids: string[],
  pivot: Point,
  delta: Point,
  rotation = 0,
): Scene {
  const selected = new Set(ids)
  const move = (p: Point) => {
    if (!rotation) return add(p, delta)
    const { x, y } = sub(p, pivot),
      { x: c, y: s } = polar(rotation, 1)
    return add(add(pivot, delta), point(x * c - y * s, x * s + y * c))
  }
  return {
    ...scene,
    items: scene.items.map((i) =>
      selected.has(i.id)
        ? {
            ...i,
            a: move(i.a),
            b: move(i.b),
            angle:
              isSource(i.kind) ||
              i.kind === 'verticalLoop' ||
              i.kind === 'prism' ||
              isCircuitComponent(i.kind)
                ? (((i.angle + rotation) % 360) + 360) % 360
                : i.angle,
            ...(i.kind === 'circuitWire' && i.circuit?.wirePoints?.length
              ? {
                  circuit: {
                    ...i.circuit,
                    wirePoints: i.circuit.wirePoints.map((wp) => move(wp)),
                  },
                }
              : {}),
            ...(rotation && isMass(i.kind)
              ? (() => {
                  const { x: c, y: s } = polar(rotation, 1)
                  return { vx: i.vx * c - i.vy * s, vy: i.vx * s + i.vy * c }
                })()
              : {}),
          }
        : i,
    ),
  }
}

export function removeItems(scene: Scene, ids: string[]): Scene {
  const removed = new Set(ids)
  const groups = scene.groups.flatMap((g) => {
    const memberIds = g.memberIds.filter((id) => !removed.has(id))
    if (memberIds.length < 2) return []
    return [
      {
        ...g,
        memberIds,
        primaryMemberId: removed.has(g.primaryMemberId) ? memberIds[0] : g.primaryMemberId,
      },
    ]
  })
  return { ...scene, items: scene.items.filter((i) => !removed.has(i.id)), groups }
}
