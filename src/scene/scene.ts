// SPDX-License-Identifier: GPL-3.0-only

import {
  circuitKinds,
  defaultCircuitData,
  isArc,
  isCircuitComponent,
  isCircuitKind,
  isDisk,
  isGlass,
  isLoop,
  makeItem,
  uuid,
  type CircuitKind,
  type Group,
  type Item,
  type Kind,
  type Mode,
  type Point,
  type Scene,
} from './model'

export const MAX_BYTES = 16 * 1024 * 1024
const MAX_ITEMS = 10_000
const versions: Record<Mode, number> = {
  optical: 15,
  electromagnetic: 1,
  gravitational: 1,
  circuit: 1,
}

// On disk, elements live in typed arrays. The editor uses one list across all tools.
type Column = { field: string; kinds: Kind[]; required?: boolean; since?: number }
const columns: Record<Mode, Column[]> = {
  optical: [
    { field: 'lightSources', kinds: ['pointSource', 'beam'], required: true },
    { field: 'mirrors', kinds: ['mirror'], required: true },
    { field: 'concaveSphericalMirrors', kinds: ['concaveMirror'] },
    { field: 'convexSphericalMirrors', kinds: ['convexMirror'] },
    { field: 'beamSplitters', kinds: ['splitter'] },
    { field: 'screens', kinds: ['screen'] },
    { field: 'apertures', kinds: ['aperture'] },
    { field: 'reflectionGratings', kinds: ['grating'] },
    { field: 'concaveGratings', kinds: ['concaveGrating'] },
    { field: 'lenses', kinds: ['convexLens', 'concaveLens'] },
    { field: 'circleGlasses', since: 15, kinds: ['circleGlass'] },
    { field: 'prisms', since: 15, kinds: ['prism'] },
    { field: 'glassSlabs', since: 15, kinds: ['slab'] },
    { field: 'circleBlockers', since: 15, kinds: ['circleBlocker'] },
    { field: 'transmissionGratings', since: 15, kinds: ['transmissionGrating'] },
  ],
  electromagnetic: [
    { field: 'charges', kinds: ['charge'] },
    { field: 'plates', kinds: ['plate'] },
    { field: 'conductors', kinds: ['wire'] },
    { field: 'verticalConductors', kinds: ['verticalWire'] },
    { field: 'planarLoops', kinds: ['loop'] },
    { field: 'verticalLoops', kinds: ['verticalLoop'] },
  ],
  gravitational: [{ field: 'bodies', kinds: ['mass'], required: true }],
  circuit: [
    { field: 'wires', kinds: ['circuitWire'] },
    {
      field: 'components',
      kinds: circuitKinds.filter((k) => k !== 'circuitWire'),
    },
  ],
}

const names: Record<Kind, string> = {
  pointSource: 'Point Source',
  beam: 'Parallel Source',
  circleGlass: 'Circular Glass',
  prism: 'Prism',
  slab: 'Glass Slab',
  circleBlocker: 'Circular Stop',
  transmissionGrating: 'Transmission Grating',
  mirror: 'Mirror',
  splitter: 'Beam Splitter',
  concaveMirror: 'Concave Spherical Mirror',
  convexMirror: 'Convex Spherical Mirror',
  screen: 'Screen',
  aperture: 'Aperture',
  grating: 'Reflection Grating',
  concaveGrating: 'Concave Grating',
  convexLens: 'Convex Lens',
  concaveLens: 'Concave Lens',
  charge: 'Point Charge',
  plate: 'Charged Plate',
  wire: 'Planar Conductor',
  verticalWire: 'Vertical Conductor',
  loop: 'Planar Current Loop',
  verticalLoop: 'Vertical Current Loop',
  mass: 'Uniform Mass',
  circuitWire: 'Wire',
  dcSource: 'DC Source',
  acSource: 'AC Source',
  ground: 'Ground',
  resistor: 'Resistor',
  rheostat: 'Rheostat',
  bulb: 'Bulb',
  thermistor: 'Thermistor',
  switchSpst: 'SPST Switch',
  switchSpdt: 'SPDT Switch',
  capacitor: 'Capacitor',
  inductor: 'Inductor',
  diode: 'Diode',
  bridgeRectifier: 'Bridge Rectifier',
  transformer: 'Transformer',
  galvanometer: 'Galvanometer',
  ammeter: 'Ammeter',
  voltmeter: 'Voltmeter',
}

function invalid(field: string): never {
  throw new Error(`无效的场景数据 / Invalid scene data: ${field}`)
}

function checkSize(text: string) {
  if (text.length > MAX_BYTES || new TextEncoder().encode(text).length > MAX_BYTES) {
    throw new Error('场景文件不能超过 16 MiB / Scene files must not exceed 16 MiB')
  }
}

// Older serializers accepted case-insensitive property names and numeric enum values.
type Read = (key: string) => unknown
function object(value: unknown, field: string): Read {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(field)
  const properties = new Map<string, unknown>()
  for (const [key, entry] of Object.entries(value)) properties.set(key.toLowerCase(), entry)
  return (key) => properties.get(key.toLowerCase())
}

function rows(read: Read, field: string, required = false): unknown[] {
  const values = read(field)
  if (values == null && !required) return []
  if (!Array.isArray(values) || values.length > MAX_ITEMS) invalid(field)
  return values
}

function choice<const T extends string>(value: unknown, field: string, options: T[]): T {
  if (value === undefined) return options[0]
  const index = options.findIndex(
    (option, i) =>
      i === value || (typeof value === 'string' && option.toLowerCase() === value.toLowerCase()),
  )
  if (index === -1) invalid(field)
  return options[index]
}

function number(read: Read, field: string, fallback?: number): number {
  const value = read(field)
  if (value === undefined && fallback !== undefined) return fallback
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > 1e9) invalid(field)
  return value
}

function point(read: Read, field: string): Point {
  const coordinates = object(read(field), field)
  return { x: number(coordinates, 'x'), y: number(coordinates, 'y') }
}

function segment(read: Read, start: Point, field = 'end') {
  const end = point(read, field)
  if (Math.hypot(end.x - start.x, end.y - start.y) <= 1e-6) invalid('zero-length element')
  return end
}

function name(read: Read, fallback: string): string {
  const value = read('name')
  if (value == null) return fallback
  if (typeof value !== 'string') invalid('name')
  return value.trim() || fallback
}

function guid(value: unknown): string {
  if (typeof value !== 'string' || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value))
    invalid('id')
  return value.toLowerCase()
}

function uniqueId(read: Read, ids: Set<string>, fallback?: string): string {
  const raw = read('id')
  const id =
    raw === undefined || raw === '00000000-0000-0000-0000-000000000000'
      ? (fallback ?? uuid())
      : guid(raw)
  if (ids.has(id)) invalid('duplicate id')
  ids.add(id)
  return id
}

function readDispersion(read: Read, item: Item) {
  item.dispersion = choice(read('dispersionMode'), 'dispersionMode', [
    'none',
    'normal',
    'anomalous',
  ])
  const level = number(read, 'dispersionLevel', 5)
  if (!Number.isInteger(level)) invalid('dispersionLevel')
  item.level = Math.max(0, Math.min(10, level))
}

function readItem(read: Read, baseKind: Kind): Item {
  if (isGlass(baseKind) || isDisk(baseKind)) {
    const a = point(read, baseKind === 'slab' ? 'start' : 'center')
    const item = makeItem(baseKind, a, baseKind === 'slab' ? segment(read, a) : a)
    if (baseKind === 'slab') {
      item.thickness = number(read, 'thickness')
      if (item.thickness < 0.001) invalid('thickness')
    } else {
      item.radius = number(read, 'radius')
      if (item.radius < 0.001) invalid('radius')
      if (baseKind === 'prism') item.angle = number(read, 'angleDegrees', 0)
    }
    if (isGlass(baseKind)) {
      item.refractiveIndex = number(read, 'refractiveIndex', 1.5)
      if (item.refractiveIndex < 1 || item.refractiveIndex > 4) invalid('refractiveIndex')
      readDispersion(read, item)
    }
    return item
  }
  if (baseKind === 'pointSource') {
    const kind = choice(read('kind'), 'kind', ['point', 'parallelLine'])
    const a = point(read, 'position')
    const b = read('end') == null && kind === 'point' ? undefined : segment(read, a)
    const item = kind === 'point' ? makeItem('pointSource', a) : makeItem('beam', a, b)
    item.composite =
      choice(read('spectrum'), 'spectrum', ['monochromatic', 'composite']) === 'composite'
    const wavelength = number(read, 'wavelengthNanometers', 580)
    item.wavelength = item.composite ? 550 : wavelength > 0 ? wavelength : 580
    item.spread = number(read, 'spreadDegrees', kind === 'point' ? 360 : 0)
    item.angle = number(read, 'directionDegrees', item.angle)
    return item
  }
  if (baseKind === 'charge' || baseKind === 'verticalWire') {
    const item = makeItem(baseKind, point(read, 'position'))
    if (baseKind === 'charge') item.charge = number(read, 'chargeNanocoulombs', 1)
    else item.current = number(read, 'currentAmperes', 1)
    return item
  }
  if (isLoop(baseKind)) {
    const item = makeItem(baseKind, point(read, 'center'))
    item.radius = number(read, 'radius', 80)
    if (item.radius <= 0) invalid('radius')
    item.current = number(read, 'currentAmperes', 1)
    if (baseKind === 'verticalLoop') item.angle = number(read, 'angleDegrees', 0)
    return item
  }
  if (baseKind === 'mass') {
    const item = makeItem('mass', point(read, 'position'))
    item.radius = number(read, 'radius', 18)
    if (item.radius <= 0) invalid('radius')
    item.mass = number(read, 'mass', 10)
    if (item.mass <= 0) invalid('mass')
    const rawVelocity = read('velocity')
    if (rawVelocity !== undefined) {
      const vel = object(rawVelocity, 'velocity')
      item.vx = number(vel, 'x', 0)
      item.vy = number(vel, 'y', 0)
    }
    return item
  }
  if (baseKind === 'circuitWire') {
    const a = point(read, 'start')
    const b = point(read, 'end')
    const item = makeItem('circuitWire', a, b)
    const rawPts = read('points')
    const wirePoints: Point[] = []
    if (rawPts !== undefined) {
      if (!Array.isArray(rawPts) || rawPts.length > 200) invalid('points')
      for (const p of rawPts) {
        const pt = object(p, 'points')
        wirePoints.push({ x: number(pt, 'x'), y: number(pt, 'y') })
      }
    }
    item.circuit = { wirePoints }
    return item
  }
  if (isCircuitComponent(baseKind)) {
    const componentKinds = circuitKinds.filter((k): k is Exclude<CircuitKind, 'circuitWire'> =>
      isCircuitComponent(k),
    )
    const kind = choice(read('kind'), 'kind', componentKinds)
    const item = makeItem(kind, point(read, 'position'))
    item.angle = number(read, 'angleDegrees', 0)
    const def = defaultCircuitData(kind)
    const rawParams = read('params')
    const p = rawParams !== undefined ? object(rawParams, 'params') : () => undefined
    const next = { ...def }
    if (def.emf !== undefined) next.emf = number(p, 'emf', def.emf)
    if (def.internalResistance !== undefined) {
      next.internalResistance = Math.max(0, number(p, 'internalResistance', def.internalResistance))
    }
    if (def.frequency !== undefined) {
      next.frequency = Math.max(0.01, number(p, 'frequency', def.frequency))
    }
    if (def.phase !== undefined) next.phase = number(p, 'phase', def.phase)
    if (def.resistance !== undefined) {
      next.resistance = Math.max(0, number(p, 'resistance', def.resistance))
    }
    if (def.wiper !== undefined) {
      next.wiper = Math.min(1, Math.max(0, number(p, 'wiper', def.wiper)))
    }
    if (def.ratedPower !== undefined) {
      next.ratedPower = Math.max(0.001, number(p, 'ratedPower', def.ratedPower))
    }
    if (def.temperature !== undefined) {
      next.temperature = Math.min(200, Math.max(-50, number(p, 'temperature', def.temperature)))
    }
    if (def.beta !== undefined) next.beta = Math.max(100, number(p, 'beta', def.beta))
    if (def.closed !== undefined) {
      const v = p('closed')
      next.closed = typeof v === 'boolean' ? v : def.closed
    }
    if (def.throwIndex !== undefined) {
      const v = p('throwIndex')
      next.throwIndex = v === 1 ? 1 : 0
    }
    if (def.capacitance !== undefined) {
      next.capacitance = Math.max(1e-6, number(p, 'capacitance', def.capacitance))
    }
    if (def.initialVoltage !== undefined) {
      next.initialVoltage = number(p, 'initialVoltage', def.initialVoltage)
    }
    if (def.inductance !== undefined) {
      next.inductance = Math.max(1e-6, number(p, 'inductance', def.inductance))
    }
    if (def.forwardVoltage !== undefined) {
      next.forwardVoltage = Math.max(0, number(p, 'forwardVoltage', def.forwardVoltage))
    }
    if (def.primaryTurns !== undefined) {
      next.primaryTurns = Math.max(1, number(p, 'primaryTurns', def.primaryTurns))
    }
    if (def.secondaryTurns !== undefined) {
      next.secondaryTurns = Math.max(1, number(p, 'secondaryTurns', def.secondaryTurns))
    }
    if (def.fullScaleCurrent !== undefined) {
      next.fullScaleCurrent = Math.max(1e-4, number(p, 'fullScaleCurrent', def.fullScaleCurrent))
    }
    if (def.centerZero !== undefined) {
      const v = p('centerZero')
      next.centerZero = typeof v === 'boolean' ? v : def.centerZero
    }
    item.circuit = next
    return item
  }

  const curved = isArc(baseKind)
  const a = point(read, curved ? 'vertex' : 'start')
  const b = segment(read, a, curved ? 'centerOfCurvature' : 'end')
  const kind =
    baseKind === 'convexLens' && choice(read('kind'), 'kind', ['convex', 'concave']) === 'concave'
      ? 'concaveLens'
      : baseKind
  const item = makeItem(kind, a, b)
  if (curved) item.arc = number(read, 'arcAngleDegrees', 180)
  switch (kind) {
    case 'plate':
      item.potential = number(read, 'potentialVolts', 0)
      break
    case 'wire':
      item.current = number(read, 'currentAmperes', 1)
      break
    case 'aperture':
      item.opening = number(read, 'openingSize', 0)
      if (item.opening < 0) invalid('openingSize')
      break
    case 'splitter':
      item.transmission = number(read, 'transmission', 0.5)
      if (item.transmission < 0 || item.transmission > 1) invalid('transmission')
      break
    case 'grating':
    case 'transmissionGrating':
    case 'concaveGrating':
      item.grooves = number(read, 'grooveDensityLinesPerMillimeter', 600)
      if (item.grooves <= 0) invalid('grooveDensityLinesPerMillimeter')
      break
    case 'convexLens':
    case 'concaveLens': {
      item.focal = Math.abs(number(read, 'focalLength'))
      if (item.focal === 0) invalid('focalLength')
      readDispersion(read, item)
      break
    }
  }
  return item
}

function readGroups(read: Read, ids: Set<string>): Group[] {
  const elements = new Set(ids)
  const groups: Group[] = []
  rows(read, 'groups').forEach((row, index) => {
    const group = object(row, 'groups')
    const id = uniqueId(group, ids)
    const raw = group('memberIds') ?? []
    if (!Array.isArray(raw)) invalid('memberIds')
    // Ignore dangling references. Each element belongs to the first valid group that claims it.
    const memberIds = [...new Set(raw.map(guid))].filter((member) => elements.has(member))
    if (memberIds.length < 2) return
    for (const member of memberIds) elements.delete(member)
    const primary = group('primaryMemberId')
    const primaryId = primary === undefined ? memberIds[0] : guid(primary)
    groups.push({
      id,
      name: name(group, `Group ${index + 1}`),
      memberIds,
      primaryMemberId: memberIds.includes(primaryId) ? primaryId : memberIds[0],
    })
  })
  return groups
}

function decode(document: unknown, mode: Mode): Scene {
  const root = object(document, 'document')
  const type = root('sceneType')
  const matches =
    type === mode ||
    (type === undefined && mode === 'optical') ||
    (mode === 'electromagnetic' && (type === 'electrostatic' || type === 'magnetostatic'))
  if (!matches) {
    throw new Error('请在对应的仿真画布打开此文件 / Open this file in the matching simulation')
  }
  const version = root('dataVersion')
  if (
    typeof version !== 'number' ||
    !Number.isInteger(version) ||
    version < 1 ||
    version > versions[mode]
  ) {
    throw new Error('不支持的场景版本 / Unsupported scene version')
  }
  const read = object(root('scene'), 'scene')
  const ids = new Set<string>()
  const items: Item[] = []
  for (const { field, kinds, required } of columns[mode]) {
    const needed =
      required ||
      (type === 'electrostatic' && field === 'charges') ||
      (type === 'magnetostatic' && field === 'conductors')
    rows(read, field, needed).forEach((row, index) => {
      const fields = object(row, field)
      const item = readItem(fields, kinds[0])
      if (mode === 'optical') {
        item.id = uniqueId(fields, ids, item.id)
        const hidden = fields('isTemporarilyHidden')
        if (hidden !== undefined && typeof hidden !== 'boolean') invalid('isTemporarilyHidden')
        item.hidden = hidden ?? false
      }
      const label = (item.composite ? 'Composite ' : '') + names[item.kind]
      item.name = name(fields, `${label} ${index + 1}`)
      items.push(item)
    })
  }
  return { name: name(read, ''), items, groups: mode === 'optical' ? readGroups(read, ids) : [] }
}

export function parseScene(text: string, mode: Mode): Scene {
  checkSize(text)
  let document: unknown
  try {
    document = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch {
    invalid('JSON')
  }
  return decode(document, mode)
}

function encodeItem(item: Item) {
  const { kind, a, b, name, id, hidden } = item
  const optical = { name, id, isTemporarilyHidden: hidden }
  const line = { ...optical, start: a, end: b }
  const arc = { ...optical, vertex: a, centerOfCurvature: b, arcAngleDegrees: item.arc }
  switch (kind) {
    case 'pointSource':
    case 'beam':
      return {
        ...optical,
        kind: kind === 'pointSource' ? 'point' : 'parallelLine',
        position: a,
        end: kind === 'beam' ? b : null,
        directionDegrees: item.angle,
        spreadDegrees: item.spread,
        wavelengthNanometers: item.composite ? 550 : item.wavelength,
        spectrum: item.composite ? 'composite' : 'monochromatic',
      }
    case 'concaveMirror':
    case 'convexMirror':
      return arc
    case 'splitter':
      return item.transmission === 0.5 ? line : { ...line, transmission: item.transmission }
    case 'circleBlocker':
      return { ...optical, center: a, radius: item.radius }
    case 'circleGlass':
    case 'prism':
    case 'slab':
      return {
        ...(kind === 'slab'
          ? { ...line, thickness: item.thickness }
          : { ...optical, center: a, radius: item.radius }),
        angleDegrees: kind === 'prism' ? item.angle : undefined,
        refractiveIndex: item.refractiveIndex,
        dispersionMode: item.dispersion,
        dispersionLevel: item.level,
      }
    case 'grating':
    case 'transmissionGrating':
    case 'concaveGrating':
      return {
        ...(kind === 'concaveGrating' ? arc : line),
        grooveDensityLinesPerMillimeter: item.grooves,
      }
    case 'aperture':
      return { ...line, openingSize: item.opening }
    case 'convexLens':
    case 'concaveLens':
      return {
        ...line,
        kind: kind === 'convexLens' ? 'convex' : 'concave',
        focalLength: item.focal,
        dispersionMode: item.dispersion,
        dispersionLevel: item.level,
      }
    case 'charge':
      return { name, position: a, chargeNanocoulombs: item.charge }
    case 'plate':
      return { name, start: a, end: b, potentialVolts: item.potential }
    case 'wire':
      return { name, start: a, end: b, currentAmperes: item.current }
    case 'verticalWire':
      return { name, position: a, currentAmperes: item.current }
    case 'loop':
    case 'verticalLoop':
      return {
        name,
        center: a,
        radius: item.radius,
        currentAmperes: item.current,
        angleDegrees: kind === 'verticalLoop' ? item.angle : undefined,
      }
    case 'mass':
      return {
        name,
        position: a,
        radius: item.radius,
        mass: item.mass,
        velocity: { x: item.vx, y: item.vy },
      }
    case 'circuitWire':
      return {
        name,
        start: a,
        end: b,
        points: item.circuit?.wirePoints ?? [],
      }
    default:
      if (isCircuitKind(kind)) {
        const { wirePoints: _ignored, ...params } = item.circuit ?? {}
        void _ignored
        return {
          name,
          kind,
          position: a,
          angleDegrees: item.angle,
          params,
        }
      }
      return line
  }
}

export function serializeScene(scene: Scene, mode: Mode): string {
  const arrays: Record<string, object[]> = {}
  const byKind = new Map<Kind, object[]>()
  // Older readers can still open documents that use only the original tools.
  let version = mode === 'optical' ? 14 : versions[mode]
  for (const { field, kinds } of columns[mode]) {
    const rows: object[] = []
    arrays[field] = rows
    for (const kind of kinds) byKind.set(kind, rows)
  }
  for (const item of scene.items) {
    const rows = byKind.get(item.kind)
    if (!rows) invalid('kind')
    rows.push(encodeItem(item))
  }
  if (mode === 'optical') {
    for (const { field, since } of columns.optical) {
      if (!since) continue
      if (arrays[field].length) version = Math.max(version, since)
      else delete arrays[field]
    }
    if (scene.items.some((i) => i.kind === 'splitter' && i.transmission !== 0.5)) version = 15
  }
  const document = {
    dataVersion: version,
    sceneType: mode === 'optical' ? undefined : mode,
    scene: { name: scene.name, ...arrays, groups: mode === 'optical' ? scene.groups : undefined },
  }
  // Apply the same geometry, ID and count limits before downloading a file.
  decode(document, mode)
  const text = JSON.stringify(document)
  checkSize(text)
  return text
}
