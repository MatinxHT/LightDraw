// SPDX-License-Identifier: GPL-3.0-only

import {
  add,
  defaultCircuitData,
  distance,
  isCircuitComponent,
  isCircuitWire,
  point,
  rad,
  type CircuitKind,
  type Item,
  type Point,
} from '../scene/model'

export type PinInfo = {
  id: string
  label: string
  local: Point
  world: Point
}

export type WaveSample = {
  t: number
  v: number
  i: number
}

export type ComponentReading = {
  voltage: number
  current: number
  power: number
  vRms: number
  iRms: number
  secondaryVoltage?: number
  secondaryCurrent?: number
  charge?: number
  energy?: number
  selfEmf?: number
  totalPower?: number
  outputPower?: number
  efficiency?: number
  deflection?: number
  overloaded: boolean
  effectiveResistance?: number
  bridgeDiodes?: [boolean, boolean, boolean, boolean]
  nodeVoltages: Record<string, number>
}

export type WireReading = {
  voltage: number
  current: number
  segments: { a: Point; b: Point; current: number }[]
}

export type JunctionBranch = {
  id: string
  dx: number
  dy: number
  /** Positive = current flowing INTO the junction, Negative = flowing OUT of the junction */
  current: number
  /** Optional connected component kind/name when branch is a direct pin */
  componentId?: string
  pinLabel?: string
}

export type JunctionNode = {
  key: string
  pos: Point
  voltage: number
  branches: JunctionBranch[]
  totalIn: number
  totalOut: number
  kclResidual: number
}

export type WireCrossing = {
  pos: Point
  jumperWireId: string
  segIndex: number
  dx: number
  dy: number
}

export type CircuitTelemetry = {
  time: number
  nodeCount: number
  componentCount: number
  wireCount: number
  shortCircuit: boolean
  hasDynamic: boolean
  hasAc: boolean
  warnings: string[]
}

export type CircuitSimulationState = {
  time: number
  topologyKey: string
  capState: Map<string, { v: number; i: number }>
  indState: Map<string, { i: number; v: number }>
  diodeState: Map<string, boolean>
  history: Map<string, WaveSample[]>
  readings: Map<string, ComponentReading>
  wireReadings: Map<string, WireReading>
  junctions: Point[]
  junctionNodes: JunctionNode[]
  wireCrossings: WireCrossing[]
  nodePotentials: Map<string, number>
  telemetry: CircuitTelemetry
  flowOffset: number
  needsBackwardEuler: boolean
}

const PIN_SNAP_TOL = 3.5
const MAX_HISTORY = 240
const G_MIN = 1e-11
const R_ON_SWITCH = 1e-4
const R_OFF_SWITCH = 1e9
const R_MIN_SOURCE = 1e-5
const R_MIN_PART = 1e-4

type LocalPin = { id: string; label: string; local: Point }

const LOCAL_PINS: Record<Exclude<CircuitKind, 'circuitWire'>, LocalPin[]> = {
  dcSource: [
    { id: 'p', label: '+', local: point(-40, 0) },
    { id: 'n', label: '−', local: point(40, 0) },
  ],
  acSource: [
    { id: 'p', label: '~1', local: point(-40, 0) },
    { id: 'n', label: '~2', local: point(40, 0) },
  ],
  ground: [{ id: 'gnd', label: 'GND', local: point(0, 0) }],
  resistor: [
    { id: 'p', label: '1', local: point(-40, 0) },
    { id: 'n', label: '2', local: point(40, 0) },
  ],
  rheostat: [
    { id: 'a', label: 'A', local: point(-40, 0) },
    { id: 'b', label: 'B', local: point(40, 0) },
    { id: 'p', label: 'P', local: point(0, -40) },
  ],
  bulb: [
    { id: 'p', label: '1', local: point(-40, 0) },
    { id: 'n', label: '2', local: point(40, 0) },
  ],
  thermistor: [
    { id: 'p', label: '1', local: point(-40, 0) },
    { id: 'n', label: '2', local: point(40, 0) },
  ],
  switchSpst: [
    { id: 'p', label: '1', local: point(-40, 0) },
    { id: 'n', label: '2', local: point(40, 0) },
  ],
  switchSpdt: [
    { id: 'com', label: 'COM', local: point(-40, 0) },
    { id: 't1', label: '1', local: point(40, -20) },
    { id: 't2', label: '2', local: point(40, 20) },
  ],
  capacitor: [
    { id: 'p', label: '+', local: point(-40, 0) },
    { id: 'n', label: '−', local: point(40, 0) },
  ],
  inductor: [
    { id: 'p', label: '1', local: point(-40, 0) },
    { id: 'n', label: '2', local: point(40, 0) },
  ],
  diode: [
    { id: 'p', label: 'A(+)', local: point(-40, 0) },
    { id: 'n', label: 'K(−)', local: point(40, 0) },
  ],
  bridgeRectifier: [
    { id: 'ac1', label: '~1', local: point(0, -60) },
    { id: 'ac2', label: '~2', local: point(0, 60) },
    { id: 'neg', label: '−', local: point(-60, 0) },
    { id: 'pos', label: '+', local: point(60, 0) },
  ],
  transformer: [
    { id: 'p1', label: 'P1', local: point(-40, -20) },
    { id: 'p2', label: 'P2', local: point(-40, 20) },
    { id: 's1', label: 'S1', local: point(40, -20) },
    { id: 's2', label: 'S2', local: point(40, 20) },
  ],
  galvanometer: [
    { id: 'p', label: '+', local: point(-40, 0) },
    { id: 'n', label: '−', local: point(40, 0) },
  ],
  ammeter: [
    { id: 'p', label: '+', local: point(-40, 0) },
    { id: 'n', label: '−', local: point(40, 0) },
  ],
  voltmeter: [
    { id: 'p', label: '+', local: point(-40, 0) },
    { id: 'n', label: '−', local: point(40, 0) },
  ],
}

export function rotateLocalPoint(p: Point, degrees: number): Point {
  const norm = ((degrees % 360) + 360) % 360
  if (norm === 0) return point(p.x, p.y)
  if (norm === 90) return point(-p.y, p.x)
  if (norm === 180) return point(-p.x, -p.y)
  if (norm === 270) return point(p.y, -p.x)
  const r = degrees * rad
  const c = Math.cos(r)
  const s = Math.sin(r)
  return point(p.x * c - p.y * s, p.x * s + p.y * c)
}

export function componentPins(item: Item): PinInfo[] {
  if (!isCircuitComponent(item.kind)) return []
  const defs = LOCAL_PINS[item.kind]
  return defs.map((d) => ({
    ...d,
    world: add(item.a, rotateLocalPoint(d.local, item.angle)),
  }))
}

export function wirePolyline(item: Item): Point[] {
  if (!isCircuitWire(item.kind)) return [item.a, item.b]
  return [item.a, ...(item.circuit?.wirePoints ?? []), item.b]
}

export function orthogonalRoute(a: Point, b: Point, verticalFirst = false): Point[] {
  if (Math.abs(a.x - b.x) < 1e-3 || Math.abs(a.y - b.y) < 1e-3) return []
  return [verticalFirst ? point(a.x, b.y) : point(b.x, a.y)]
}

export function simplifyPolyline(pts: Point[]): Point[] {
  if (pts.length <= 2) return pts
  const deduped: Point[] = [pts[0]]
  for (let i = 1; i < pts.length; i++) {
    if (distance(pts[i], deduped[deduped.length - 1]) > 0.5) deduped.push(pts[i])
  }
  if (deduped.length <= 2) return deduped
  const out: Point[] = [deduped[0]]
  for (let i = 1; i < deduped.length - 1; i++) {
    const prev = out[out.length - 1]
    const curr = deduped[i]
    const next = deduped[i + 1]
    const collinearX = Math.abs(prev.x - curr.x) < 0.5 && Math.abs(curr.x - next.x) < 0.5
    const collinearY = Math.abs(prev.y - curr.y) < 0.5 && Math.abs(curr.y - next.y) < 0.5
    if (!collinearX && !collinearY) out.push(curr)
  }
  out.push(deduped[deduped.length - 1])
  return out
}

export function thermistorResistance(item: Item): number {
  const c = { ...defaultCircuitData('thermistor'), ...item.circuit }
  const r25 = Math.max(R_MIN_PART, c.resistance ?? 100)
  const temp = c.temperature ?? 25
  const beta = c.beta ?? 3500
  const invT = 1 / (temp + 273.15) - 1 / 298.15
  return Math.max(R_MIN_PART, Math.min(1e9, r25 * Math.exp(beta * invT)))
}

export function circuitTimeScale(density: number): number {
  const clamped = Math.max(1, Math.min(100, density))
  return Math.pow(10, -3 + (3 * (clamped - 1)) / 99)
}

export function pointToSegmentDistance(p: Point, a: Point, b: Point): { dist: number; t: number } {
  const vx = b.x - a.x
  const vy = b.y - a.y
  const len2 = vx * vx + vy * vy
  if (len2 < 1e-9) return { dist: distance(p, a), t: 0 }
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / len2))
  return { dist: Math.hypot(p.x - (a.x + vx * t), p.y - (a.y + vy * t)), t }
}

type PinNodeRef = { itemId: string; pinId: string; pos: Point }
type WireSeg = { wireId: string; a: Point; b: Point }

type Netlist = {
  nodeCount: number
  pinNodes: Map<string, number> // `${itemId}:${pinId}` -> node index (0 = GND)
  wireNodes: Map<string, number> // wireId -> node index
  junctions: Point[]
  junctionKeys: string[]
  wireCrossings: WireCrossing[]
  wireTopology: {
    wireId: string
    net: number
    pts: Point[]
    subEdges: { uKey: string; vKey: string; a: Point; b: Point }[]
  }[]
  pinKeys: Map<string, string> // `${itemId}:${pinId}` -> vertex key
  pinMeta: Map<string, { itemId: string; pinId: string; label: string; compCenter: Point }>
  vertexPos: Map<string, Point>
  keyToNet: Map<string, number>
}

class DSU {
  parent: number[]
  constructor(n: number) {
    this.parent = Array.from({ length: n }, (_, i) => i)
  }
  find(x: number): number {
    while (this.parent[x] !== x) {
      this.parent[x] = this.parent[this.parent[x]]
      x = this.parent[x]
    }
    return x
  }
  union(a: number, b: number) {
    const ra = this.find(a)
    const rb = this.find(b)
    if (ra !== rb) this.parent[ra] = rb
  }
}

function quantizeKey(p: Point): string {
  return `${Math.round(p.x / 2) * 2},${Math.round(p.y / 2) * 2}`
}

function segmentStrictIntersection(
  a1: Point,
  b1: Point,
  a2: Point,
  b2: Point,
): { pos: Point; t: number; u: number } | null {
  const rx = b1.x - a1.x
  const ry = b1.y - a1.y
  const sx = b2.x - a2.x
  const sy = b2.y - a2.y
  const denom = rx * sy - ry * sx
  if (Math.abs(denom) < 1e-6) return null
  const qpx = a2.x - a1.x
  const qpy = a2.y - a1.y
  const t = (qpx * sy - qpy * sx) / denom
  const u = (qpx * ry - qpy * rx) / denom
  if (t <= 0.03 || t >= 0.97 || u <= 0.03 || u >= 0.97) return null
  return { pos: point(a1.x + t * rx, a1.y + t * ry), t, u }
}

export function extractNetlist(items: Item[]): Netlist {
  const components = items.filter((i) => isCircuitComponent(i.kind))
  const wires = items.filter((i) => isCircuitWire(i.kind))

  const pinRefs: PinNodeRef[] = []
  const pinMeta = new Map<
    string,
    { itemId: string; pinId: string; label: string; compCenter: Point }
  >()
  for (const c of components) {
    for (const pin of componentPins(c)) {
      pinRefs.push({ itemId: c.id, pinId: pin.id, pos: pin.world })
      pinMeta.set(`${c.id}:${pin.id}`, {
        itemId: c.id,
        pinId: pin.id,
        label: pin.label,
        compCenter: c.a,
      })
    }
  }

  // Build vertex list: all pin positions + all wire endpoints/vertices
  const vertices: Point[] = []
  const vertexKeys: string[] = []
  const keyToVertex = new Map<string, number>()

  function internVertex(p: Point): number {
    for (let i = 0; i < vertices.length; i++) {
      if (distance(vertices[i], p) <= PIN_SNAP_TOL) return i
    }
    const idx = vertices.length
    vertices.push(p)
    const k = quantizeKey(p)
    vertexKeys.push(k)
    keyToVertex.set(k, idx)
    return idx
  }

  const pinVertexIdx = new Map<string, number>()
  for (const ref of pinRefs) {
    const idx = internVertex(ref.pos)
    pinVertexIdx.set(`${ref.itemId}:${ref.pinId}`, idx)
  }

  const wirePolyIdx: { wire: Item; indices: number[]; pts: Point[] }[] = []
  const wireSegments: { wireIndex: number; a: Point; b: Point; vA: number }[] = []
  for (let wIdx = 0; wIdx < wires.length; wIdx++) {
    const w = wires[wIdx]
    const pts = wirePolyline(w)
    const indices = pts.map((p) => internVertex(p))
    wirePolyIdx.push({ wire: w, indices, pts })
    for (let s = 0; s < pts.length - 1; s++) {
      wireSegments.push({ wireIndex: wIdx, a: pts[s], b: pts[s + 1], vA: indices[s] })
    }
  }

  const dsu = new DSU(vertices.length)
  // Union vertices along each wire
  for (const wp of wirePolyIdx) {
    for (let i = 1; i < wp.indices.length; i++) {
      dsu.union(wp.indices[0], wp.indices[i])
    }
  }

  // T-junction detection: vertex sitting in the interior of another wire segment connects electrically
  for (let vIdx = 0; vIdx < vertices.length; vIdx++) {
    const p = vertices[vIdx]
    for (const seg of wireSegments) {
      const { dist } = pointToSegmentDistance(p, seg.a, seg.b)
      if (dist <= PIN_SNAP_TOL) {
        dsu.union(vIdx, seg.vA)
      }
    }
  }

  // Collect roots
  const rootToTempId = new Map<number, number>()
  function getTempNet(vIdx: number): number {
    const r = dsu.find(vIdx)
    let id = rootToTempId.get(r)
    if (id === undefined) {
      id = rootToTempId.size
      rootToTempId.set(r, id)
    }
    return id
  }
  for (let i = 0; i < vertices.length; i++) getTempNet(i)
  const tempCount = rootToTempId.size

  // Find explicit ground nets
  const groundedNets = new Set<number>()
  for (const c of components) {
    if (c.kind === 'ground') {
      const v = pinVertexIdx.get(`${c.id}:gnd`)
      if (v !== undefined) groundedNets.add(getTempNet(v))
    }
  }

  // Build component-level islands to auto-ground floating islands (transformers keep primary & secondary isolated!)
  const islandDsu = new DSU(Math.max(1, tempCount))
  for (const c of components) {
    if (c.kind === 'ground') continue
    if (c.kind === 'transformer') {
      const p1 = pinVertexIdx.get(`${c.id}:p1`)
      const p2 = pinVertexIdx.get(`${c.id}:p2`)
      const s1 = pinVertexIdx.get(`${c.id}:s1`)
      const s2 = pinVertexIdx.get(`${c.id}:s2`)
      if (p1 !== undefined && p2 !== undefined) islandDsu.union(getTempNet(p1), getTempNet(p2))
      if (s1 !== undefined && s2 !== undefined) islandDsu.union(getTempNet(s1), getTempNet(s2))
    } else {
      const pins = componentPins(c)
      if (pins.length >= 2) {
        const base = getTempNet(pinVertexIdx.get(`${c.id}:${pins[0].id}`)!)
        for (let k = 1; k < pins.length; k++) {
          const other = getTempNet(pinVertexIdx.get(`${c.id}:${pins[k].id}`)!)
          islandDsu.union(base, other)
        }
      }
    }
  }

  const islandHasGround = new Set<number>()
  for (const g of groundedNets) islandHasGround.add(islandDsu.find(g))

  // Prefer negative terminal of a source as auto-reference for any ungrounded island
  for (const c of components) {
    if (c.kind === 'dcSource' || c.kind === 'acSource') {
      const negV = pinVertexIdx.get(`${c.id}:n`)
      if (negV !== undefined) {
        const net = getTempNet(negV)
        const isl = islandDsu.find(net)
        if (!islandHasGround.has(isl)) {
          groundedNets.add(net)
          islandHasGround.add(isl)
        }
      }
    }
  }
  // Prefer S2 of transformer secondary if still ungrounded
  for (const c of components) {
    if (c.kind === 'transformer') {
      const s2V = pinVertexIdx.get(`${c.id}:s2`)
      if (s2V !== undefined) {
        const net = getTempNet(s2V)
        const isl = islandDsu.find(net)
        if (!islandHasGround.has(isl)) {
          groundedNets.add(net)
          islandHasGround.add(isl)
        }
      }
    }
  }
  // Fallback: pick first net in any remaining island
  for (let net = 0; net < tempCount; net++) {
    const isl = islandDsu.find(net)
    if (!islandHasGround.has(isl)) {
      groundedNets.add(net)
      islandHasGround.add(isl)
    }
  }

  // Assign final MNA node indices (0 = ground, 1..nodeCount-1 = non-ground)
  const tempToFinal = new Map<number, number>()
  let nextNode = 1
  for (let net = 0; net < tempCount; net++) {
    if (groundedNets.has(net)) tempToFinal.set(net, 0)
    else tempToFinal.set(net, nextNode++)
  }

  const pinNodes = new Map<string, number>()
  const pinKeys = new Map<string, string>()
  const vertexPos = new Map<string, Point>()
  const keyToNet = new Map<string, number>()
  for (let i = 0; i < vertices.length; i++) {
    const key = `v${i}`
    vertexPos.set(key, vertices[i])
    keyToNet.set(key, tempToFinal.get(getTempNet(i))!)
  }
  for (const ref of pinRefs) {
    const pk = `${ref.itemId}:${ref.pinId}`
    const vIdx = pinVertexIdx.get(pk)!
    pinNodes.set(pk, tempToFinal.get(getTempNet(vIdx))!)
    pinKeys.set(pk, `v${vIdx}`)
  }

  const wireNodes = new Map<string, number>()
  const wireTopology: Netlist['wireTopology'] = []
  for (const wp of wirePolyIdx) {
    const net = tempToFinal.get(getTempNet(wp.indices[0]))!
    wireNodes.set(wp.wire.id, net)
    const subEdges: { uKey: string; vKey: string; a: Point; b: Point }[] = []
    for (let s = 0; s < wp.pts.length - 1; s++) {
      const a = wp.pts[s]
      const b = wp.pts[s + 1]
      const uIdx = wp.indices[s]
      const vIdx = wp.indices[s + 1]
      // Collect any interior vertices (T-junctions) sitting on segment a->b
      const interior: { idx: number; t: number; pos: Point }[] = []
      for (let v = 0; v < vertices.length; v++) {
        if (v === uIdx || v === vIdx) continue
        const { dist, t } = pointToSegmentDistance(vertices[v], a, b)
        if (dist <= PIN_SNAP_TOL && t > 0.02 && t < 0.98) {
          interior.push({ idx: v, t, pos: vertices[v] })
        }
      }
      interior.sort((x, y) => x.t - y.t)
      const chain: { idx: number; pos: Point }[] = [
        { idx: uIdx, pos: a },
        ...interior.map((m) => ({ idx: m.idx, pos: m.pos })),
        { idx: vIdx, pos: b },
      ]
      for (let k = 0; k < chain.length - 1; k++) {
        subEdges.push({
          uKey: `v${chain[k].idx}`,
          vKey: `v${chain[k + 1].idx}`,
          a: chain[k].pos,
          b: chain[k + 1].pos,
        })
      }
    }
    wireTopology.push({
      wireId: wp.wire.id,
      net,
      pts: wp.pts,
      subEdges,
    })
  }

  // True branch degree at each vertex: count all incident split wire sub-edges + component pins
  const branchDegree = new Int32Array(vertices.length)
  for (const ref of pinRefs) {
    const v = pinVertexIdx.get(`${ref.itemId}:${ref.pinId}`)!
    branchDegree[v]++
  }
  for (const wt of wireTopology) {
    for (const se of wt.subEdges) {
      if (se.uKey === se.vKey) continue
      branchDegree[Number(se.uKey.slice(1))]++
      branchDegree[Number(se.vKey.slice(1))]++
    }
  }

  const junctions: Point[] = []
  const junctionKeys: string[] = []
  for (let vIdx = 0; vIdx < vertices.length; vIdx++) {
    if (branchDegree[vIdx] >= 3) {
      junctions.push(vertices[vIdx])
      junctionKeys.push(`v${vIdx}`)
    }
  }

  // Detect unconnected wire crossings (虚接 -> semicircular jump arc / 括弧绕开)
  type RawSeg = { wireId: string; wireIdx: number; segIndex: number; a: Point; b: Point }
  const allSegs: RawSeg[] = []
  for (let wIdx = 0; wIdx < wirePolyIdx.length; wIdx++) {
    const wp = wirePolyIdx[wIdx]
    for (let s = 0; s < wp.pts.length - 1; s++) {
      if (distance(wp.pts[s], wp.pts[s + 1]) > 1) {
        allSegs.push({
          wireId: wp.wire.id,
          wireIdx: wIdx,
          segIndex: s,
          a: wp.pts[s],
          b: wp.pts[s + 1],
        })
      }
    }
  }
  const wireCrossings: WireCrossing[] = []
  for (let i = 0; i < allSegs.length; i++) {
    for (let j = i + 1; j < allSegs.length; j++) {
      const s1 = allSegs[i]
      const s2 = allSegs[j]
      if (s1.wireId === s2.wireId && Math.abs(s1.segIndex - s2.segIndex) <= 1) continue
      const hit = segmentStrictIntersection(s1.a, s1.b, s2.a, s2.b)
      if (!hit) continue
      // Skip if any electrical vertex/junction sits right at this crossing
      if (vertices.some((v) => distance(v, hit.pos) <= PIN_SNAP_TOL)) continue
      // Choose jumper wire: horizontal jumps over vertical; otherwise later wire jumps
      const s1Horiz = Math.abs(s1.b.x - s1.a.x) >= Math.abs(s1.b.y - s1.a.y)
      const s2Horiz = Math.abs(s2.b.x - s2.a.x) >= Math.abs(s2.b.y - s2.a.y)
      const jumper = s1Horiz && !s2Horiz ? s1 : s2Horiz && !s1Horiz ? s2 : s2
      const len = Math.max(1e-6, distance(jumper.a, jumper.b))
      wireCrossings.push({
        pos: hit.pos,
        jumperWireId: jumper.wireId,
        segIndex: jumper.segIndex,
        dx: (jumper.b.x - jumper.a.x) / len,
        dy: (jumper.b.y - jumper.a.y) / len,
      })
    }
  }

  return {
    nodeCount: nextNode,
    pinNodes,
    wireNodes,
    junctions,
    junctionKeys,
    wireCrossings,
    wireTopology,
    pinKeys,
    pinMeta,
    vertexPos,
    keyToNet,
  }
}

// Gaussian elimination with partial pivoting
export function solveLinearSystem(
  A: Float64Array,
  b: Float64Array,
  n: number,
): Float64Array | null {
  if (n === 0) return new Float64Array(0)
  const M = new Float64Array(A)
  const rhs = new Float64Array(b)
  for (let col = 0; col < n; col++) {
    let pivotRow = col
    let maxVal = Math.abs(M[col * n + col])
    for (let row = col + 1; row < n; row++) {
      const val = Math.abs(M[row * n + col])
      if (val > maxVal) {
        maxVal = val
        pivotRow = row
      }
    }
    if (maxVal < 1e-18 || !Number.isFinite(maxVal)) return null
    if (pivotRow !== col) {
      for (let k = col; k < n; k++) {
        const tmp = M[col * n + k]
        M[col * n + k] = M[pivotRow * n + k]
        M[pivotRow * n + k] = tmp
      }
      const tmpB = rhs[col]
      rhs[col] = rhs[pivotRow]
      rhs[pivotRow] = tmpB
    }
    const pivot = M[col * n + col]
    for (let row = col + 1; row < n; row++) {
      const factor = M[row * n + col] / pivot
      if (factor === 0) continue
      M[row * n + col] = 0
      for (let k = col + 1; k < n; k++) {
        M[row * n + k] -= factor * M[col * n + k]
      }
      rhs[row] -= factor * rhs[col]
    }
  }
  const x = new Float64Array(n)
  for (let row = n - 1; row >= 0; row--) {
    let sum = rhs[row]
    for (let k = row + 1; k < n; k++) sum -= M[row * n + k] * x[k]
    const val = sum / M[row * n + row]
    if (!Number.isFinite(val)) return null
    x[row] = val
  }
  return x
}

function topologySignature(items: Item[]): string {
  return items
    .map((i) => {
      if (isCircuitWire(i.kind)) {
        const pts = wirePolyline(i)
          .map((p) => `${Math.round(p.x)},${Math.round(p.y)}`)
          .join(';')
        return `W:${i.id}:${pts}`
      }
      if (isCircuitComponent(i.kind)) {
        const sw =
          i.kind === 'switchSpst'
            ? `:c=${i.circuit?.closed ? 1 : 0}`
            : i.kind === 'switchSpdt'
              ? `:t=${i.circuit?.throwIndex ?? 0}`
              : ''
        return `C:${i.id}:${i.kind}:${Math.round(i.a.x)},${Math.round(i.a.y)}:${Math.round(i.angle)}${sw}`
      }
      return ''
    })
    .join('|')
}

export function createCircuitState(items: Item[]): CircuitSimulationState {
  const capState = new Map<string, { v: number; i: number }>()
  const indState = new Map<string, { i: number; v: number }>()
  const diodeState = new Map<string, boolean>()
  for (const item of items) {
    if (item.kind === 'capacitor') {
      capState.set(item.id, { v: item.circuit?.initialVoltage ?? 0, i: 0 })
    } else if (item.kind === 'inductor') {
      indState.set(item.id, { i: 0, v: 0 })
    } else if (item.kind === 'diode') {
      diodeState.set(item.id, false)
    }
  }
  const state: CircuitSimulationState = {
    time: 0,
    topologyKey: topologySignature(items),
    capState,
    indState,
    diodeState,
    history: new Map(),
    readings: new Map(),
    wireReadings: new Map(),
    junctions: [],
    junctionNodes: [],
    wireCrossings: [],
    nodePotentials: new Map(),
    telemetry: {
      time: 0,
      nodeCount: 0,
      componentCount: 0,
      wireCount: 0,
      shortCircuit: false,
      hasDynamic: false,
      hasAc: false,
      warnings: [],
    },
    flowOffset: 0,
    needsBackwardEuler: true,
  }
  // Solve initial operating point (t = 0)
  stepCircuitSimulation(state, items, 1e-4, false)
  state.time = 0
  state.telemetry.time = 0
  return state
}

function solveWireCurrents(
  netlist: Netlist,
  pinCurrents: Map<string, number>, // positive = current entering the pin from the wire network
  nodeVoltages: Float64Array,
): { wireReadings: Map<string, WireReading>; junctionNodes: JunctionNode[] } {
  const result = new Map<string, WireReading>()
  // Track solved branch currents incident to each vertex key for KCL junction inspection
  const vertexBranches = new Map<string, JunctionBranch[]>()
  const addBranch = (vKey: string, b: JunctionBranch) => {
    let arr = vertexBranches.get(vKey)
    if (!arr) {
      arr = []
      vertexBranches.set(vKey, arr)
    }
    arr.push(b)
  }

  // Add component pin branches directly attached to vertices
  for (const [pinKey, currentIntoComponent] of pinCurrents.entries()) {
    const vKey = netlist.pinKeys.get(pinKey)
    const meta = netlist.pinMeta.get(pinKey)
    const vPos = vKey ? netlist.vertexPos.get(vKey) : undefined
    if (!vKey || !meta || !vPos) continue
    const dxRaw = meta.compCenter.x - vPos.x
    const dyRaw = meta.compCenter.y - vPos.y
    const len = Math.hypot(dxRaw, dyRaw) || 1
    // Signed current INTO vertex = -currentIntoComponent
    addBranch(vKey, {
      id: `pin:${pinKey}`,
      dx: dxRaw / len,
      dy: dyRaw / len,
      current: Math.abs(currentIntoComponent) < 1e-12 ? 0 : -currentIntoComponent,
      componentId: meta.itemId,
      pinLabel: meta.label,
    })
  }

  // Group wires by net
  const byNet = new Map<number, Netlist['wireTopology']>()
  for (const w of netlist.wireTopology) {
    let list = byNet.get(w.net)
    if (!list) {
      list = []
      byNet.set(w.net, list)
    }
    list.push(w)
  }

  // Group external pin injections by vertex key
  const vertexInjection = new Map<string, number>()
  for (const [pinKey, currentIntoComponent] of pinCurrents.entries()) {
    const vKey = netlist.pinKeys.get(pinKey)
    if (!vKey) continue
    // Current flowing OUT of component INTO wire vertex = -currentIntoComponent
    vertexInjection.set(vKey, (vertexInjection.get(vKey) ?? 0) - currentIntoComponent)
  }

  for (const [net, wires] of byNet.entries()) {
    const vPotential = net === 0 ? 0 : (nodeVoltages[net - 1] ?? 0)
    if (wires.length === 0) continue
    const vSet = new Map<string, number>()
    for (const w of wires) {
      for (const se of w.subEdges) {
        if (!vSet.has(se.uKey)) vSet.set(se.uKey, vSet.size)
        if (!vSet.has(se.vKey)) vSet.set(se.vKey, vSet.size)
      }
    }
    const m = vSet.size
    if (m <= 1) {
      for (const w of wires) result.set(w.wireId, { voltage: vPotential, current: 0, segments: [] })
      continue
    }

    const adj = new DSU(m)
    for (const w of wires) {
      for (const se of w.subEdges) adj.union(vSet.get(se.uKey)!, vSet.get(se.vKey)!)
    }
    const pinned = new Set<number>()
    for (let i = 0; i < m; i++) pinned.add(adj.find(i))

    const L = new Float64Array(m * m)
    const rhs = new Float64Array(m)
    for (const [k, idx] of vSet.entries()) {
      rhs[idx] = vertexInjection.get(k) ?? 0
    }
    for (const w of wires) {
      for (const se of w.subEdges) {
        const u = vSet.get(se.uKey)!
        const v = vSet.get(se.vKey)!
        if (u === v) continue
        L[u * m + u] += 1
        L[v * m + v] += 1
        L[u * m + v] -= 1
        L[v * m + u] -= 1
      }
    }
    for (const p of pinned) {
      for (let j = 0; j < m; j++) L[p * m + j] = 0
      L[p * m + p] = 1
      rhs[p] = 0
    }
    const phi = solveLinearSystem(L, rhs, m)
    for (const w of wires) {
      let maxCurrent = 0
      const segments = w.subEdges.map((se, sIdx) => {
        const u = vSet.get(se.uKey)!
        const v = vSet.get(se.vKey)!
        const raw = phi ? phi[u] - phi[v] : 0
        const curr = Math.abs(raw) < 1e-12 ? 0 : raw
        if (Math.abs(curr) > Math.abs(maxCurrent)) maxCurrent = curr
        const len = Math.hypot(se.b.x - se.a.x, se.b.y - se.a.y) || 1
        const ux = (se.b.x - se.a.x) / len
        const uy = (se.b.y - se.a.y) / len
        if (se.uKey !== se.vKey) {
          // curr flows from u -> v, so INTO u is -curr, INTO v is +curr
          addBranch(se.uKey, {
            id: `w:${w.wireId}:${sIdx}:u`,
            dx: ux,
            dy: uy,
            current: -curr,
          })
          addBranch(se.vKey, {
            id: `w:${w.wireId}:${sIdx}:v`,
            dx: -ux,
            dy: -uy,
            current: curr,
          })
        }
        return { a: se.a, b: se.b, current: curr }
      })
      result.set(w.wireId, {
        voltage: vPotential,
        current: maxCurrent,
        segments,
      })
    }
  }

  // Assemble exact KCL JunctionNode summaries for all true junctions (branchDegree >= 3)
  const junctionNodes: JunctionNode[] = []
  for (const vKey of netlist.junctionKeys) {
    const pos = netlist.vertexPos.get(vKey)
    if (!pos) continue
    const net = netlist.keyToNet.get(vKey) ?? 0
    const voltage = net === 0 ? 0 : (nodeVoltages[net - 1] ?? 0)
    const branches = vertexBranches.get(vKey) ?? []
    let totalIn = 0
    let totalOut = 0
    for (const b of branches) {
      if (b.current > 0) totalIn += b.current
      else if (b.current < 0) totalOut += -b.current
    }
    junctionNodes.push({
      key: quantizeKey(pos),
      pos,
      voltage: Math.abs(voltage) < 1e-10 ? 0 : voltage,
      branches,
      totalIn,
      totalOut,
      kclResidual: Math.abs(totalIn - totalOut),
    })
  }

  return { wireReadings: result, junctionNodes }
}

export function stepCircuitSimulation(
  state: CircuitSimulationState,
  items: Item[],
  dt: number,
  advanceTime = true,
): void {
  const sig = topologySignature(items)
  if (sig !== state.topologyKey) {
    state.topologyKey = sig
    state.needsBackwardEuler = true
    // Ensure newly added dynamic elements have initial entries
    for (const item of items) {
      if (item.kind === 'capacitor' && !state.capState.has(item.id)) {
        state.capState.set(item.id, { v: item.circuit?.initialVoltage ?? 0, i: 0 })
      } else if (item.kind === 'inductor' && !state.indState.has(item.id)) {
        state.indState.set(item.id, { i: 0, v: 0 })
      } else if (item.kind === 'diode' && !state.diodeState.has(item.id)) {
        state.diodeState.set(item.id, false)
      }
    }
  }

  const components = items.filter((i) => isCircuitComponent(i.kind))
  const wires = items.filter((i) => isCircuitWire(i.kind))
  const netlist = extractNetlist(items)
  state.junctions = netlist.junctions
  state.wireCrossings = netlist.wireCrossings

  const hasDynamic = components.some((c) => c.kind === 'capacitor' || c.kind === 'inductor')
  const hasAc = components.some((c) => c.kind === 'acSource')
  const hasDiodes = components.some((c) => c.kind === 'diode' || c.kind === 'bridgeRectifier')

  // Determine adaptive substeps for stability & accuracy
  let substeps = 1
  if (advanceTime && (hasDynamic || hasAc)) {
    let minPeriod = 1
    for (const c of components) {
      if (c.kind === 'acSource') {
        const f = Math.max(0.01, c.circuit?.frequency ?? 2)
        minPeriod = Math.min(minPeriod, 1 / f)
      }
    }
    // Also estimate LC natural period if both L and C exist
    let minL = Infinity
    let minC = Infinity
    for (const c of components) {
      if (c.kind === 'inductor') minL = Math.min(minL, (c.circuit?.inductance ?? 500) * 1e-3)
      if (c.kind === 'capacitor') minC = Math.min(minC, (c.circuit?.capacitance ?? 500) * 1e-6)
    }
    if (Number.isFinite(minL) && Number.isFinite(minC)) {
      const tLC = 2 * Math.PI * Math.sqrt(Math.max(1e-12, minL * minC))
      minPeriod = Math.min(minPeriod, tLC)
    }
    const targetH = Math.max(1e-5, minPeriod / 48)
    substeps = Math.max(1, Math.min(60, Math.ceil(dt / targetH)))
  }

  const h = Math.max(1e-6, dt / substeps)
  const numV = Math.max(0, netlist.nodeCount - 1)

  // Assign auxiliary current variables
  const auxIndex = new Map<string, number>()
  let auxCount = 0
  for (const c of components) {
    if (
      c.kind === 'dcSource' ||
      c.kind === 'acSource' ||
      c.kind === 'inductor' ||
      c.kind === 'ammeter' ||
      c.kind === 'transformer'
    ) {
      auxIndex.set(c.id, numV + auxCount++)
    }
  }
  const dim = numV + auxCount

  const nodeOf = (itemId: string, pinId: string): number =>
    netlist.pinNodes.get(`${itemId}:${pinId}`) ?? 0

  let lastSol: Float64Array | null = null
  let shortCircuit = false

  for (let step = 0; step < substeps; step++) {
    const nextTime = advanceTime ? state.time + h : state.time
    const useBE = state.needsBackwardEuler || !advanceTime
    const maxIter = hasDiodes ? 10 : 1
    let sol: Float64Array | null = null

    for (let iter = 0; iter < maxIter; iter++) {
      const A = new Float64Array(dim * dim)
      const z = new Float64Array(dim)

      // Tiny gmin from every non-ground node to ground to guarantee non-singularity
      for (let i = 0; i < numV; i++) A[i * dim + i] += G_MIN

      const stampG = (n1: number, n2: number, g: number) => {
        if (n1 > 0) A[(n1 - 1) * dim + (n1 - 1)] += g
        if (n2 > 0) A[(n2 - 1) * dim + (n2 - 1)] += g
        if (n1 > 0 && n2 > 0) {
          A[(n1 - 1) * dim + (n2 - 1)] -= g
          A[(n2 - 1) * dim + (n1 - 1)] -= g
        }
      }
      const stampI = (nFrom: number, nTo: number, current: number) => {
        // Current source pointing from nFrom to nTo
        if (nFrom > 0) z[nFrom - 1] -= current
        if (nTo > 0) z[nTo - 1] += current
      }

      for (const c of components) {
        const p = c.circuit ?? {}
        switch (c.kind) {
          case 'ground':
            break
          case 'dcSource':
          case 'acSource': {
            const np = nodeOf(c.id, 'p')
            const nn = nodeOf(c.id, 'n')
            const k = auxIndex.get(c.id)!
            const r = Math.max(
              R_MIN_SOURCE,
              p.internalResistance ?? (c.kind === 'dcSource' ? 1 : 0.2),
            )
            let emf = p.emf ?? (c.kind === 'dcSource' ? 6 : 12)
            if (c.kind === 'acSource') {
              const freq = Math.max(0.01, p.frequency ?? 2)
              const phase = (p.phase ?? 0) * rad
              emf = Math.SQRT2 * emf * Math.sin(2 * Math.PI * freq * nextTime + phase)
            }
            // Variable x[k] = I_out (leaving '+' terminal into circuit, entering '-' terminal)
            // KCL at '+': -I_out; KCL at '-': +I_out
            if (np > 0) {
              A[(np - 1) * dim + k] -= 1
              A[k * dim + (np - 1)] += 1
            }
            if (nn > 0) {
              A[(nn - 1) * dim + k] += 1
              A[k * dim + (nn - 1)] -= 1
            }
            // Voltage eq: V+ - V- + r * I_out = E
            A[k * dim + k] += r
            z[k] += emf
            break
          }
          case 'resistor':
          case 'bulb':
          case 'voltmeter':
          case 'galvanometer': {
            const np = nodeOf(c.id, 'p')
            const nn = nodeOf(c.id, 'n')
            const defR = c.kind === 'voltmeter' ? 1e7 : c.kind === 'galvanometer' ? 100 : 10
            const r = Math.max(R_MIN_PART, p.resistance ?? defR)
            stampG(np, nn, 1 / r)
            break
          }
          case 'thermistor': {
            const np = nodeOf(c.id, 'p')
            const nn = nodeOf(c.id, 'n')
            const r = thermistorResistance(c)
            stampG(np, nn, 1 / r)
            break
          }
          case 'rheostat': {
            const na = nodeOf(c.id, 'a')
            const nb = nodeOf(c.id, 'b')
            const np = nodeOf(c.id, 'p')
            const rMax = Math.max(R_MIN_PART, p.resistance ?? 50)
            const w = Math.max(0, Math.min(1, p.wiper ?? 0.5))
            const r1 = Math.max(R_MIN_PART, w * rMax)
            const r2 = Math.max(R_MIN_PART, (1 - w) * rMax)
            stampG(na, np, 1 / r1)
            stampG(np, nb, 1 / r2)
            break
          }
          case 'switchSpst': {
            const np = nodeOf(c.id, 'p')
            const nn = nodeOf(c.id, 'n')
            const r = p.closed ? R_ON_SWITCH : R_OFF_SWITCH
            stampG(np, nn, 1 / r)
            break
          }
          case 'switchSpdt': {
            const nCom = nodeOf(c.id, 'com')
            const n1 = nodeOf(c.id, 't1')
            const n2 = nodeOf(c.id, 't2')
            const tIdx = p.throwIndex ?? 0
            stampG(nCom, n1, 1 / (tIdx === 0 ? R_ON_SWITCH : R_OFF_SWITCH))
            stampG(nCom, n2, 1 / (tIdx === 1 ? R_ON_SWITCH : R_OFF_SWITCH))
            break
          }
          case 'ammeter': {
            const np = nodeOf(c.id, 'p')
            const nn = nodeOf(c.id, 'n')
            const k = auxIndex.get(c.id)!
            const rA = Math.max(0, p.resistance ?? 0.01)
            // Variable x[k] = I from p to n
            if (np > 0) {
              A[(np - 1) * dim + k] += 1
              A[k * dim + (np - 1)] += 1
            }
            if (nn > 0) {
              A[(nn - 1) * dim + k] -= 1
              A[k * dim + (nn - 1)] -= 1
            }
            A[k * dim + k] -= rA
            break
          }
          case 'capacitor': {
            const np = nodeOf(c.id, 'p')
            const nn = nodeOf(c.id, 'n')
            const cap = Math.max(1e-12, (p.capacitance ?? 500) * 1e-6)
            const prev = state.capState.get(c.id) ?? { v: p.initialVoltage ?? 0, i: 0 }
            const gEq = useBE ? cap / h : (2 * cap) / h
            const iEq = useBE ? gEq * prev.v : gEq * prev.v + prev.i
            stampG(np, nn, gEq)
            // I_C = gEq * (Vp - Vn) - iEq  => current source iEq from nn to np
            stampI(nn, np, iEq)
            break
          }
          case 'inductor': {
            const np = nodeOf(c.id, 'p')
            const nn = nodeOf(c.id, 'n')
            const k = auxIndex.get(c.id)!
            const ind = Math.max(1e-9, (p.inductance ?? 500) * 1e-3)
            const rL = Math.max(0, p.resistance ?? 0.5)
            const prev = state.indState.get(c.id) ?? { i: 0, v: 0 }
            // x[k] = I_L from np to nn
            if (np > 0) {
              A[(np - 1) * dim + k] += 1
              A[k * dim + (np - 1)] += 1
            }
            if (nn > 0) {
              A[(nn - 1) * dim + k] -= 1
              A[k * dim + (nn - 1)] -= 1
            }
            if (useBE) {
              const rEq = rL + ind / h
              A[k * dim + k] -= rEq
              z[k] -= (ind / h) * prev.i
            } else {
              const rEq = rL + (2 * ind) / h
              A[k * dim + k] -= rEq
              z[k] -= ((2 * ind) / h) * prev.i + prev.v
            }
            break
          }
          case 'diode': {
            const np = nodeOf(c.id, 'p')
            const nn = nodeOf(c.id, 'n')
            const vf = Math.max(0, p.forwardVoltage ?? 0.7)
            const rOn = Math.max(0.05, p.resistance ?? 0.5)
            const on = state.diodeState.get(c.id) ?? false
            if (on) {
              const g = 1 / rOn
              stampG(np, nn, g)
              // I_D = g * (Vp - Vn - vf) => current source g*vf from nn to np
              stampI(nn, np, g * vf)
            } else {
              stampG(np, nn, 1e-9)
            }
            break
          }
          case 'bridgeRectifier': {
            const nAc1 = nodeOf(c.id, 'ac1')
            const nAc2 = nodeOf(c.id, 'ac2')
            const nNeg = nodeOf(c.id, 'neg')
            const nPos = nodeOf(c.id, 'pos')
            const vf = Math.max(0, p.forwardVoltage ?? 0.7)
            const rOn = Math.max(0.05, p.resistance ?? 0.5)
            // D1: neg->ac1, D2: ac1->pos, D3: neg->ac2, D4: ac2->pos
            const pairs: [string, number, number][] = [
              [`${c.id}:d1`, nNeg, nAc1],
              [`${c.id}:d2`, nAc1, nPos],
              [`${c.id}:d3`, nNeg, nAc2],
              [`${c.id}:d4`, nAc2, nPos],
            ]
            for (const [key, na, nk] of pairs) {
              const on = state.diodeState.get(key) ?? false
              if (on) {
                const g = 1 / rOn
                stampG(na, nk, g)
                stampI(nk, na, g * vf)
              } else {
                stampG(na, nk, 1e-9)
              }
            }
            break
          }
          case 'transformer': {
            const np1 = nodeOf(c.id, 'p1')
            const np2 = nodeOf(c.id, 'p2')
            const ns1 = nodeOf(c.id, 's1')
            const ns2 = nodeOf(c.id, 's2')
            const kIdx = auxIndex.get(c.id)!
            const n1 = Math.max(1, p.primaryTurns ?? 200)
            const n2 = Math.max(1, p.secondaryTurns ?? 100)
            const ratio = n1 / n2
            // Auxiliary variable x[kIdx] = I_s (leaving s1 into secondary load, entering s2)
            // Primary current I_p (entering p1, leaving p2) = I_s / ratio
            if (np1 > 0) {
              A[(np1 - 1) * dim + kIdx] += 1 / ratio
              A[kIdx * dim + (np1 - 1)] += 1
            }
            if (np2 > 0) {
              A[(np2 - 1) * dim + kIdx] -= 1 / ratio
              A[kIdx * dim + (np2 - 1)] -= 1
            }
            if (ns1 > 0) {
              A[(ns1 - 1) * dim + kIdx] -= 1
              A[kIdx * dim + (ns1 - 1)] -= ratio
            }
            if (ns2 > 0) {
              A[(ns2 - 1) * dim + kIdx] += 1
              A[kIdx * dim + (ns2 - 1)] += ratio
            }
            // Tiny leakage stabilization across windings
            A[kIdx * dim + kIdx] += 1e-7
            break
          }
        }
      }

      sol = solveLinearSystem(A, z, dim)
      if (!sol) break

      if (!hasDiodes) break
      let changed = false
      for (const c of components) {
        if (c.kind === 'diode') {
          const np = nodeOf(c.id, 'p')
          const nn = nodeOf(c.id, 'n')
          const vp = np > 0 ? sol[np - 1] : 0
          const vn = nn > 0 ? sol[nn - 1] : 0
          const vf = Math.max(0, c.circuit?.forwardVoltage ?? 0.7)
          const wasOn = state.diodeState.get(c.id) ?? false
          const nowOn = wasOn ? vp - vn > vf - 1e-4 : vp - vn >= vf + 1e-4
          if (nowOn !== wasOn) {
            state.diodeState.set(c.id, nowOn)
            changed = true
          }
        } else if (c.kind === 'bridgeRectifier') {
          const vf = Math.max(0, c.circuit?.forwardVoltage ?? 0.7)
          const pairs: [string, number, number][] = [
            [`${c.id}:d1`, nodeOf(c.id, 'neg'), nodeOf(c.id, 'ac1')],
            [`${c.id}:d2`, nodeOf(c.id, 'ac1'), nodeOf(c.id, 'pos')],
            [`${c.id}:d3`, nodeOf(c.id, 'neg'), nodeOf(c.id, 'ac2')],
            [`${c.id}:d4`, nodeOf(c.id, 'ac2'), nodeOf(c.id, 'pos')],
          ]
          for (const [key, na, nk] of pairs) {
            const va = na > 0 ? sol[na - 1] : 0
            const vk = nk > 0 ? sol[nk - 1] : 0
            const wasOn = state.diodeState.get(key) ?? false
            const nowOn = wasOn ? va - vk > vf - 1e-4 : va - vk >= vf + 1e-4
            if (nowOn !== wasOn) {
              state.diodeState.set(key, nowOn)
              changed = true
            }
          }
        }
      }
      if (!changed) break
    }

    if (!sol) break
    lastSol = sol

    // Update capacitor & inductor states after each substep
    if (advanceTime) {
      const useBE = state.needsBackwardEuler
      for (const c of components) {
        if (c.kind === 'capacitor') {
          const np = nodeOf(c.id, 'p')
          const nn = nodeOf(c.id, 'n')
          const vNow = (np > 0 ? sol[np - 1] : 0) - (nn > 0 ? sol[nn - 1] : 0)
          const cap = Math.max(1e-12, (c.circuit?.capacitance ?? 500) * 1e-6)
          const prev = state.capState.get(c.id) ?? { v: c.circuit?.initialVoltage ?? 0, i: 0 }
          const iNow = useBE
            ? (cap / h) * (vNow - prev.v)
            : ((2 * cap) / h) * (vNow - prev.v) - prev.i
          state.capState.set(c.id, { v: vNow, i: iNow })
        } else if (c.kind === 'inductor') {
          const np = nodeOf(c.id, 'p')
          const nn = nodeOf(c.id, 'n')
          const k = auxIndex.get(c.id)!
          const iNow = sol[k]
          const rL = Math.max(0, c.circuit?.resistance ?? 0.5)
          const vTotal = (np > 0 ? sol[np - 1] : 0) - (nn > 0 ? sol[nn - 1] : 0)
          const vInd = vTotal - rL * iNow
          state.indState.set(c.id, { i: iNow, v: vInd })
        }
      }
      state.time = nextTime
      state.needsBackwardEuler = false
    }
  }

  // Extract readings from the latest solution
  const readings = new Map<string, ComponentReading>()
  const pinCurrents = new Map<string, number>() // current entering pin from wire network
  const warnings: string[] = []

  const getV = (n: number) => (lastSol && n > 0 ? lastSol[n - 1] : 0)
  const sampleTime = state.time

  for (const c of components) {
    const p = c.circuit ?? {}
    const pins = componentPins(c)
    const nodeVoltages: Record<string, number> = {}
    for (const pin of pins) {
      nodeVoltages[pin.id] = getV(nodeOf(c.id, pin.id))
    }

    let voltage = 0
    let current = 0
    let secondaryVoltage: number | undefined
    let secondaryCurrent: number | undefined
    let charge: number | undefined
    let energy: number | undefined
    let selfEmf: number | undefined
    let totalPower: number | undefined
    let outputPower: number | undefined
    let efficiency: number | undefined
    let deflection: number | undefined
    let effectiveResistance: number | undefined
    let bridgeDiodes: [boolean, boolean, boolean, boolean] | undefined
    let overloaded = false

    switch (c.kind) {
      case 'ground':
        break
      case 'dcSource':
      case 'acSource': {
        const vp = nodeVoltages.p ?? 0
        const vn = nodeVoltages.n ?? 0
        voltage = vp - vn
        const k = auxIndex.get(c.id)!
        current = lastSol ? lastSol[k] : 0 // current leaving '+' into circuit
        pinCurrents.set(`${c.id}:p`, -current)
        pinCurrents.set(`${c.id}:n`, current)
        const emfInst =
          c.kind === 'dcSource'
            ? (p.emf ?? 6)
            : Math.SQRT2 *
              (p.emf ?? 12) *
              Math.sin(
                2 * Math.PI * Math.max(0.01, p.frequency ?? 2) * sampleTime + (p.phase ?? 0) * rad,
              )
        totalPower = emfInst * current
        outputPower = voltage * current
        if (c.kind === 'dcSource' && Math.abs(emfInst) > 1e-6 && current > 1e-6) {
          efficiency = Math.max(0, Math.min(1, voltage / emfInst))
        }
        if (Math.abs(current) > 500) {
          overloaded = true
          shortCircuit = true
        }
        break
      }
      case 'resistor':
      case 'bulb':
      case 'voltmeter':
      case 'galvanometer': {
        const vp = nodeVoltages.p ?? 0
        const vn = nodeVoltages.n ?? 0
        voltage = vp - vn
        const defR = c.kind === 'voltmeter' ? 1e7 : c.kind === 'galvanometer' ? 100 : 10
        const r = Math.max(R_MIN_PART, p.resistance ?? defR)
        effectiveResistance = r
        current = voltage / r
        pinCurrents.set(`${c.id}:p`, current)
        pinCurrents.set(`${c.id}:n`, -current)
        if (c.kind === 'bulb') {
          const rated = Math.max(0.01, p.ratedPower ?? 2)
          if (Math.abs(voltage * current) > rated * 2.5) overloaded = true
        } else if (c.kind === 'galvanometer') {
          const ig = Math.max(1e-7, (p.fullScaleCurrent ?? 1) * 1e-3)
          deflection = current / ig
          if (Math.abs(deflection) > 1.02) overloaded = true
        }
        break
      }
      case 'thermistor': {
        const vp = nodeVoltages.p ?? 0
        const vn = nodeVoltages.n ?? 0
        voltage = vp - vn
        const r = thermistorResistance(c)
        effectiveResistance = r
        current = voltage / r
        pinCurrents.set(`${c.id}:p`, current)
        pinCurrents.set(`${c.id}:n`, -current)
        break
      }
      case 'rheostat': {
        const va = nodeVoltages.a ?? 0
        const vb = nodeVoltages.b ?? 0
        const vp = nodeVoltages.p ?? 0
        const rMax = Math.max(R_MIN_PART, p.resistance ?? 50)
        const w = Math.max(0, Math.min(1, p.wiper ?? 0.5))
        const r1 = Math.max(R_MIN_PART, w * rMax)
        const r2 = Math.max(R_MIN_PART, (1 - w) * rMax)
        const iAP = (va - vp) / r1
        const iPB = (vp - vb) / r2
        voltage = va - vp
        current = iAP
        secondaryVoltage = vp - vb
        secondaryCurrent = iPB
        effectiveResistance = w * rMax
        pinCurrents.set(`${c.id}:a`, iAP)
        pinCurrents.set(`${c.id}:p`, iPB - iAP)
        pinCurrents.set(`${c.id}:b`, -iPB)
        break
      }
      case 'switchSpst': {
        const vp = nodeVoltages.p ?? 0
        const vn = nodeVoltages.n ?? 0
        voltage = vp - vn
        const r = p.closed ? R_ON_SWITCH : R_OFF_SWITCH
        current = voltage / r
        pinCurrents.set(`${c.id}:p`, current)
        pinCurrents.set(`${c.id}:n`, -current)
        break
      }
      case 'switchSpdt': {
        const vCom = nodeVoltages.com ?? 0
        const v1 = nodeVoltages.t1 ?? 0
        const v2 = nodeVoltages.t2 ?? 0
        const tIdx = p.throwIndex ?? 0
        const i1 = (vCom - v1) / (tIdx === 0 ? R_ON_SWITCH : R_OFF_SWITCH)
        const i2 = (vCom - v2) / (tIdx === 1 ? R_ON_SWITCH : R_OFF_SWITCH)
        voltage = tIdx === 0 ? vCom - v1 : vCom - v2
        current = tIdx === 0 ? i1 : i2
        pinCurrents.set(`${c.id}:com`, i1 + i2)
        pinCurrents.set(`${c.id}:t1`, -i1)
        pinCurrents.set(`${c.id}:t2`, -i2)
        break
      }
      case 'ammeter': {
        const vp = nodeVoltages.p ?? 0
        const vn = nodeVoltages.n ?? 0
        voltage = vp - vn
        const k = auxIndex.get(c.id)!
        current = lastSol ? lastSol[k] : 0
        pinCurrents.set(`${c.id}:p`, current)
        pinCurrents.set(`${c.id}:n`, -current)
        break
      }
      case 'capacitor': {
        const vp = nodeVoltages.p ?? 0
        const vn = nodeVoltages.n ?? 0
        voltage = vp - vn
        const cap = Math.max(1e-12, (p.capacitance ?? 500) * 1e-6)
        const cs = state.capState.get(c.id)
        current = cs ? cs.i : 0
        charge = cap * voltage
        energy = 0.5 * cap * voltage * voltage
        pinCurrents.set(`${c.id}:p`, current)
        pinCurrents.set(`${c.id}:n`, -current)
        break
      }
      case 'inductor': {
        const vp = nodeVoltages.p ?? 0
        const vn = nodeVoltages.n ?? 0
        voltage = vp - vn
        const k = auxIndex.get(c.id)!
        current = lastSol ? lastSol[k] : 0
        const ind = Math.max(1e-9, (p.inductance ?? 500) * 1e-3)
        const rL = Math.max(0, p.resistance ?? 0.5)
        selfEmf = -(voltage - rL * current)
        energy = 0.5 * ind * current * current
        pinCurrents.set(`${c.id}:p`, current)
        pinCurrents.set(`${c.id}:n`, -current)
        break
      }
      case 'diode': {
        const vp = nodeVoltages.p ?? 0
        const vn = nodeVoltages.n ?? 0
        voltage = vp - vn
        const vf = Math.max(0, p.forwardVoltage ?? 0.7)
        const rOn = Math.max(0.05, p.resistance ?? 0.5)
        const on = state.diodeState.get(c.id) ?? false
        current = on ? (voltage - vf) / rOn : voltage * 1e-9
        pinCurrents.set(`${c.id}:p`, current)
        pinCurrents.set(`${c.id}:n`, -current)
        break
      }
      case 'bridgeRectifier': {
        const vAc1 = nodeVoltages.ac1 ?? 0
        const vAc2 = nodeVoltages.ac2 ?? 0
        const vNeg = nodeVoltages.neg ?? 0
        const vPos = nodeVoltages.pos ?? 0
        const vf = Math.max(0, p.forwardVoltage ?? 0.7)
        const rOn = Math.max(0.05, p.resistance ?? 0.5)
        const d1On = state.diodeState.get(`${c.id}:d1`) ?? false
        const d2On = state.diodeState.get(`${c.id}:d2`) ?? false
        const d3On = state.diodeState.get(`${c.id}:d3`) ?? false
        const d4On = state.diodeState.get(`${c.id}:d4`) ?? false
        const iD1 = d1On ? (vNeg - vAc1 - vf) / rOn : (vNeg - vAc1) * 1e-9
        const iD2 = d2On ? (vAc1 - vPos - vf) / rOn : (vAc1 - vPos) * 1e-9
        const iD3 = d3On ? (vNeg - vAc2 - vf) / rOn : (vNeg - vAc2) * 1e-9
        const iD4 = d4On ? (vAc2 - vPos - vf) / rOn : (vAc2 - vPos) * 1e-9
        // Pin currents (positive = entering the bridge from external wire)
        pinCurrents.set(`${c.id}:ac1`, iD2 - iD1)
        pinCurrents.set(`${c.id}:ac2`, iD4 - iD3)
        pinCurrents.set(`${c.id}:pos`, -(iD2 + iD4))
        pinCurrents.set(`${c.id}:neg`, iD1 + iD3)
        // Primary readings = DC output (U_DC, I_DC); secondary = AC input (U_AC, I_AC)
        voltage = vPos - vNeg
        current = iD2 + iD4
        secondaryVoltage = vAc1 - vAc2
        secondaryCurrent = iD2 - iD1
        bridgeDiodes = [iD1 > 1e-4, iD2 > 1e-4, iD3 > 1e-4, iD4 > 1e-4]
        break
      }
      case 'transformer': {
        const vp1 = nodeVoltages.p1 ?? 0
        const vp2 = nodeVoltages.p2 ?? 0
        const vs1 = nodeVoltages.s1 ?? 0
        const vs2 = nodeVoltages.s2 ?? 0
        const kIdx = auxIndex.get(c.id)!
        const n1 = Math.max(1, p.primaryTurns ?? 200)
        const n2 = Math.max(1, p.secondaryTurns ?? 100)
        const ratio = n1 / n2
        const iSec = lastSol ? lastSol[kIdx] : 0
        const iPri = iSec / ratio
        voltage = vp1 - vp2
        current = iPri
        secondaryVoltage = vs1 - vs2
        secondaryCurrent = iSec
        pinCurrents.set(`${c.id}:p1`, iPri)
        pinCurrents.set(`${c.id}:p2`, -iPri)
        pinCurrents.set(`${c.id}:s1`, -iSec)
        pinCurrents.set(`${c.id}:s2`, iSec)
        break
      }
    }

    const power =
      c.kind === 'rheostat'
        ? Math.abs(voltage * current) + Math.abs((secondaryVoltage ?? 0) * (secondaryCurrent ?? 0))
        : voltage * current

    // Record history sample for oscilloscope & RMS calculation
    let hist = state.history.get(c.id)
    if (!hist) {
      hist = []
      state.history.set(c.id, hist)
    }
    if (advanceTime || hist.length === 0) {
      hist.push({ t: sampleTime, v: voltage, i: current })
      if (hist.length > MAX_HISTORY) hist.shift()
    } else {
      hist[hist.length - 1] = { t: sampleTime, v: voltage, i: current }
    }

    // Compute RMS over recent samples
    let sumV2 = 0
    let sumI2 = 0
    for (const s of hist) {
      sumV2 += s.v * s.v
      sumI2 += s.i * s.i
    }
    const vRms = hist.length > 0 ? Math.sqrt(sumV2 / hist.length) : Math.abs(voltage)
    const iRms = hist.length > 0 ? Math.sqrt(sumI2 / hist.length) : Math.abs(current)

    readings.set(c.id, {
      voltage: Math.abs(voltage) < 1e-10 ? 0 : voltage,
      current: Math.abs(current) < 1e-11 ? 0 : current,
      power: Math.abs(power) < 1e-11 ? 0 : power,
      vRms,
      iRms,
      secondaryVoltage,
      secondaryCurrent,
      charge,
      energy,
      selfEmf,
      totalPower,
      outputPower,
      efficiency,
      deflection,
      overloaded,
      effectiveResistance,
      bridgeDiodes,
      nodeVoltages,
    })
  }

  // Prune stale history entries for deleted items
  const activeIds = new Set(components.map((c) => c.id))
  for (const id of state.history.keys()) {
    if (!activeIds.has(id)) state.history.delete(id)
  }

  if (shortCircuit) warnings.push('short')

  state.readings = readings
  const solvedWires = solveWireCurrents(
    netlist,
    pinCurrents,
    lastSol ? lastSol.subarray(0, numV) : new Float64Array(numV),
  )
  state.wireReadings = solvedWires.wireReadings
  state.junctionNodes = solvedWires.junctionNodes
  state.telemetry = {
    time: state.time,
    nodeCount: netlist.nodeCount,
    componentCount: components.length,
    wireCount: wires.length,
    shortCircuit,
    hasDynamic,
    hasAc,
    warnings,
  }
}

export function formatSI(value: number, unit: string, digits = 2): string {
  if (!Number.isFinite(value)) return `— ${unit}`
  const abs = Math.abs(value)
  if (abs < 1e-11) return `0 ${unit}`
  if (abs >= 1e6) return `${(value / 1e6).toFixed(digits)} M${unit}`
  if (abs >= 1e3) return `${(value / 1e3).toFixed(digits)} k${unit}`
  if (abs >= 1) return `${value.toFixed(digits)} ${unit}`
  if (abs >= 1e-3) return `${(value * 1e3).toFixed(digits)} m${unit}`
  if (abs >= 1e-6) return `${(value * 1e6).toFixed(digits)} µ${unit}`
  return `${(value * 1e9).toFixed(digits)} n${unit}`
}

export function formatVoltage(v: number): string {
  return formatSI(v, 'V', 2)
}

export function formatCurrent(i: number): string {
  return formatSI(i, 'A', 2)
}

export function formatResistance(r: number): string {
  return formatSI(r, 'Ω', 2)
}

export function formatPower(p: number): string {
  return formatSI(p, 'W', 2)
}

export function formatTime(t: number): string {
  if (t < 1e-3) return `${(t * 1e6).toFixed(0)} µs`
  if (t < 1) return `${(t * 1e3).toFixed(1)} ms`
  return `${t.toFixed(2)} s`
}

// Re-export type for convenience
export type { WireSeg }
