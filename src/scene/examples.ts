// SPDX-License-Identifier: GPL-3.0-only

import { names, type T } from '../i18n/catalog'
import {
  add,
  defaultCircuitData,
  makeItem,
  point,
  polar,
  sub,
  type CircuitData,
  type CircuitKind,
  type Item,
  type Mode,
  type Scene,
} from './model'

type Example = [string, string, () => Item[]]
function vertical(kind: Item['kind'], x: number, r: number) {
  return makeItem(kind, point(x, r), point(x, -r))
}
function tiltedBeam(x: number, y: number, angle: number, halfWidth: number) {
  const center = point(x, y)
  const offset = polar(angle + 90, halfWidth)
  return makeItem('beam', add(center, offset), sub(center, offset))
}
function massBody(x: number, y: number, radius: number, mass: number, vx = 0, vy = 0) {
  return { ...makeItem('mass', point(x, y)), radius, mass, vx, vy }
}
function part(
  kind: Exclude<CircuitKind, 'circuitWire'>,
  x: number,
  y: number,
  angle = 0,
  params: Partial<CircuitData> = {},
): Item {
  const item = makeItem(kind, point(x, y))
  item.angle = angle
  item.circuit = { ...defaultCircuitData(kind), ...params }
  return item
}
function wirePath(...pts: [number, number][]): Item {
  const world = pts.map(([x, y]) => point(x, y))
  const item = makeItem('circuitWire', world[0], world[world.length - 1])
  item.circuit = { wirePoints: world.slice(1, -1) }
  return item
}
export const examples: Record<Mode, Example[]> = {
  optical: [
    [
      '凸透镜色散',
      'Lens dispersion',
      () => [
        { ...vertical('beam', -355, 122), composite: true, wavelength: 550 },
        { ...vertical('convexLens', -105, 172), focal: 280, dispersion: 'normal', level: 6 },
        vertical('screen', 355, 214),
      ],
    ],
    [
      '三棱镜色散',
      'Prism dispersion',
      () => [
        { ...tiltedBeam(-365, 60, -18.59, 4), composite: true, wavelength: 550 },
        { ...makeItem('prism', point(-80, 0), point(-80, -180)), dispersion: 'normal', level: 8 },
        vertical('screen', 365, 205),
      ],
    ],
    [
      '玻璃砖全反射',
      'Total internal reflection',
      () => [
        tiltedBeam(-290, 0, -25, 16),
        { ...makeItem('slab', point(-335, 0), point(335, 0)), thickness: 160 },
      ],
    ],
    [
      '圆形玻璃聚焦',
      'Glass disk focus',
      () => [
        vertical('beam', -350, 102),
        makeItem('circleGlass', point(-55, 0), point(105, 0)),
        vertical('screen', 335, 180),
      ],
    ],
    [
      '分光与反射',
      'Beam splitting',
      () => [
        vertical('beam', -335, 54),
        makeItem('splitter', point(-150, -80), point(10, 80)),
        makeItem('mirror', point(-160, 75), point(10, 245)),
        vertical('screen', 325, 232),
      ],
    ],
    [
      '凹面镜聚焦',
      'Mirror focus',
      () => [
        vertical('beam', -345, 125),
        { ...makeItem('concaveMirror', point(300, 0), point(-150, 0)), arc: 62 },
      ],
    ],
    [
      '双镜面反射',
      'Two mirrors',
      () => [
        { ...makeItem('pointSource', point(-300, 20)), angle: -8, spread: 38 },
        makeItem('mirror', point(40, -170), point(105, 165)),
        makeItem('mirror', point(260, -130), point(430, 80)),
        makeItem('mirror', point(-70, 230), point(285, 230)),
      ],
    ],
  ],
  electromagnetic: [
    [
      '电磁复合场',
      'Electric & magnetic',
      () => [
        makeItem('charge', point(-150, 0)),
        { ...makeItem('charge', point(150, 0)), charge: -1 },
        makeItem('verticalWire', point(0, 130)),
        { ...makeItem('verticalWire', point(0, -130)), current: -1 },
      ],
    ],
    [
      '电偶极子',
      'Electric dipole',
      () => [
        makeItem('charge', point(-150, 0)),
        { ...makeItem('charge', point(150, 0)), charge: -1 },
      ],
    ],
    [
      '平行板电容器',
      'Parallel plates',
      () => [
        { ...vertical('plate', -115, 195), potential: 100 },
        { ...vertical('plate', 115, 195), potential: -100 },
      ],
    ],
    [
      '反向平行电流',
      'Opposing currents',
      () => [
        makeItem('verticalWire', point(-130, 0)),
        { ...makeItem('verticalWire', point(130, 0)), current: -1 },
      ],
    ],
    ['圆形电流', 'Current loop', () => [makeItem('verticalLoop', point(0, 0), point(150, 0))]],
    ['平面线圈', 'Planar loop', () => [makeItem('loop', point(0, 0), point(155, 0))]],
  ],
  gravitational: [
    [
      '双星引力轨道',
      'Binary orbit',
      () => [massBody(-130, 0, 22, 650, 0, 70.71), massBody(130, 0, 22, 650, 0, -70.71)],
    ],
    [
      '行星椭圆轨道',
      'Planetary orbit',
      () => [
        massBody(0, 0, 30, 1400, 0, -1.56),
        massBody(185, 0, 13, 18, 0, 174),
        massBody(-265, 0, 10, 8, 0, -118),
      ],
    ],
    [
      '三星混沌',
      'Three-body chaos',
      () => [
        massBody(-189, 47, 20, 520, 47.2, 43.8),
        massBody(189, -47, 19, 480, 47.2, 43.8),
        massBody(17.2, -4.3, 17, 440, -107.2727, -99.5455),
      ],
    ],
    [
      '弹性正碰·动量守恒',
      'Head-on elastic collision',
      () => [massBody(-190, 0, 24, 20, 135, 0), massBody(50, 0, 24, 20, 0, 0)],
    ],
    [
      '不等质量斜碰',
      'Oblique collision',
      () => [massBody(-200, -18, 28, 60, 130, 0), massBody(40, 10, 18, 15, -20, 0)],
    ],
  ],
  circuit: [
    [
      '闭合电路欧姆定律',
      "Closed-circuit Ohm's law",
      () => [
        part('dcSource', -200, 0, 90, { emf: 6, internalResistance: 1 }),
        part('voltmeter', -340, 0, 90, { resistance: 1e7 }),
        part('ammeter', -60, -120, 0, { resistance: 0.01 }),
        part('resistor', 100, -120, 0, { resistance: 2 }),
        part('rheostat', 60, 120, 0, { resistance: 20, wiper: 0.45 }),
        part('switchSpst', -100, 120, 0, { closed: true }),
        wirePath([-200, -40], [-200, -120], [-100, -120]),
        wirePath([-20, -120], [60, -120]),
        wirePath([140, -120], [200, -120], [200, 80], [60, 80]),
        wirePath([20, 120], [-60, 120]),
        wirePath([-140, 120], [-200, 120], [-200, 40]),
        wirePath([-340, -40], [-340, -120], [-200, -120]),
        wirePath([-340, 40], [-340, 120], [-200, 120]),
      ],
    ],
    [
      '自制欧姆表（表头改装）',
      'DIY Ohmmeter (Galvanometer)',
      () => [
        part('dcSource', -220, 0, 90, { emf: 1.5, internalResistance: 1 }),
        part('galvanometer', -80, -120, 0, {
          fullScaleCurrent: 1,
          resistance: 100,
          centerZero: false,
        }),
        part('switchSpdt', 80, -120, 0, { throwIndex: 1 }),
        part('resistor', 220, 0, 90, { resistance: 1500 }),
        part('rheostat', -40, 120, 0, { resistance: 2000, wiper: 0.6995 }),
        wirePath([-220, -40], [-220, -120], [-120, -120]),
        wirePath([-40, -120], [40, -120]),
        wirePath([120, -100], [220, -100], [220, -40]),
        wirePath([220, 40], [220, 80], [-40, 80]),
        wirePath([120, -140], [160, -140], [160, 80]),
        wirePath([-80, 120], [-220, 120], [-220, 40]),
      ],
    ],
    [
      '分压式伏安法测小灯泡',
      'Voltage-divider bulb test',
      () => [
        part('rheostat', 0, 40, 0, { resistance: 20, wiper: 0.65 }),
        part('dcSource', -40, 140, 180, { emf: 6, internalResistance: 0.5 }),
        part('switchSpst', -160, 140, 0, { closed: true }),
        part('ammeter', -40, -60, 180, { resistance: 0.01 }),
        part('bulb', -160, -60, 180, { resistance: 10, ratedPower: 2 }),
        part('voltmeter', -160, -140, 180, { resistance: 1e7 }),
        wirePath([0, 140], [140, 140], [140, 40], [40, 40]),
        wirePath([-80, 140], [-120, 140]),
        wirePath([-200, 140], [-200, 40], [-40, 40]),
        wirePath([0, 0], [0, -60]),
        wirePath([-80, -60], [-120, -60]),
        wirePath([-200, -60], [-200, 40]),
        wirePath([-120, -140], [-120, -60]),
        wirePath([-200, -140], [-200, -60]),
      ],
    ],
    [
      'RL 断电自感（灯泡闪亮）',
      'RL Self-induction flash',
      () => [
        part('dcSource', -220, 0, 90, { emf: 6, internalResistance: 0.5 }),
        part('switchSpst', -100, -120, 0, { closed: true }),
        part('inductor', 40, 0, 90, { inductance: 800, resistance: 4 }),
        part('bulb', 180, 0, 90, { resistance: 20, ratedPower: 2 }),
        wirePath([-220, -40], [-220, -120], [-140, -120]),
        wirePath([-60, -120], [180, -120], [180, -40]),
        wirePath([40, -120], [40, -40]),
        wirePath([40, 40], [40, 120]),
        wirePath([180, 40], [180, 120], [-220, 120], [-220, 40]),
      ],
    ],
    [
      'LC 电磁振荡电路',
      'LC Electromagnetic oscillation',
      () => [
        part('capacitor', 0, 0, 90, { capacitance: 500, initialVoltage: 6 }),
        part('dcSource', -220, 0, 90, { emf: 6, internalResistance: 1 }),
        part('switchSpdt', 0, -100, 270, { throwIndex: 1 }),
        part('galvanometer', 140, -140, 0, {
          fullScaleCurrent: 250,
          resistance: 0.5,
          centerZero: true,
        }),
        part('inductor', 240, 0, 90, { inductance: 500, resistance: 0 }),
        wirePath([0, -60], [0, -40]),
        wirePath([-20, -140], [-220, -140], [-220, -40]),
        wirePath([20, -140], [100, -140]),
        wirePath([180, -140], [240, -140], [240, -40]),
        wirePath([-220, 40], [-220, 120], [240, 120], [240, 40]),
        wirePath([0, 40], [0, 120]),
      ],
    ],
    [
      '交流变压器与半波整流',
      'AC Transformer & Rectifier',
      () => [
        part('acSource', -220, 0, 90, { emf: 12, frequency: 2, internalResistance: 0.1 }),
        part('transformer', -60, 0, 0, { primaryTurns: 200, secondaryTurns: 100 }),
        part('diode', 60, -80, 0, { forwardVoltage: 0.7, resistance: 0.5 }),
        part('resistor', 160, 0, 90, { resistance: 20 }),
        part('voltmeter', 260, 0, 90, { resistance: 1e7 }),
        wirePath([-220, -40], [-220, -80], [-100, -80], [-100, -20]),
        wirePath([-220, 40], [-220, 80], [-100, 80], [-100, 20]),
        wirePath([-20, -20], [-20, -80], [20, -80]),
        wirePath([100, -80], [160, -80], [160, -40]),
        wirePath([160, 40], [160, 80], [-20, 80], [-20, 20]),
        wirePath([260, -40], [260, -80], [160, -80]),
        wirePath([260, 40], [260, 80], [160, 80]),
      ],
    ],
    [
      '交变电流桥式整流',
      'AC Bridge Rectifier',
      () => [
        part('resistor', 140, 20, 90, { resistance: 100 }),
        part('acSource', -340, 0, 90, { emf: 10, frequency: 2, internalResistance: 0.1 }),
        part('bridgeRectifier', -140, 0, 0, { forwardVoltage: 0.7, resistance: 0.5 }),
        part('switchSpst', 40, -40, 90, { closed: false }),
        part('capacitor', 40, 80, 90, { capacitance: 500, initialVoltage: 0 }),
        part('voltmeter', 300, 20, 90, { resistance: 1e7 }),
        // AC source to Top (~1) and Bottom (~2) pins of diamond bridge rectifier
        wirePath([-340, -40], [-340, -120], [-140, -120], [-140, -60]),
        wirePath([-340, 40], [-340, 120], [-140, 120], [-140, 60]),
        // Right (+ = DC+) pin to top load rail
        wirePath([-80, 0], [-40, 0], [-40, -120], [300, -120], [300, -20]),
        // Left (- = DC-) pin down & across bottom AC wire (with jump arc at (-240, 120)) to bottom load rail
        wirePath([-200, 0], [-240, 0], [-240, 160], [300, 160], [300, 60]),
        // Optional filter capacitor branch (double-click switch to smooth pulsating DC)
        wirePath([40, -80], [40, -120]),
        wirePath([40, 0], [40, 40]),
        wirePath([40, 120], [40, 160]),
        // Load resistor to DC+ and DC- rails
        wirePath([140, -20], [140, -120]),
        wirePath([140, 60], [140, 160]),
      ],
    ],
    [
      '测量电源电动势和内阻',
      'Measure EMF & Internal r',
      () => [
        part('rheostat', 120, 160, 0, { resistance: 20, wiper: 0.25 }),
        part('dcSource', -240, 20, 90, { emf: 1.5, internalResistance: 1.2 }),
        part('ammeter', -80, -120, 0, { resistance: 0.5 }),
        part('switchSpdt', -80, -20, 270, { throwIndex: 0 }),
        part('voltmeter', -80, 80, 90, { resistance: 3000 }),
        part('switchSpst', -160, 160, 0, { closed: true }),
        wirePath([-240, -20], [-240, -120], [-120, -120]),
        wirePath([-40, -120], [220, -120], [220, 120], [120, 120]),
        wirePath([80, 160], [-120, 160]),
        wirePath([-200, 160], [-240, 160], [-240, 60]),
        wirePath([-100, -60], [-140, -60], [-140, -120]),
        wirePath([-60, -60], [-20, -60], [-20, -120]),
        wirePath([-80, 20], [-80, 40]),
        wirePath([-80, 120], [-80, 160]),
      ],
    ],
  ],
}

export function example(mode: Mode, index: number, t: T): Scene {
  if (index < 0)
    return {
      name: t('空白场景', 'Untitled'),
      exampleName: ['空白场景', 'Untitled'],
      items: [],
      groups: [],
    }
  const [cn, english, create] = examples[mode][index]
  const items = create()
  items.forEach((i, k) => {
    if (i.exampleName) {
      i.name = t(...i.exampleName)
      return
    }
    const tool = i.composite ? 'whiteBeam' : i.kind
    const number =
      1 +
      items.slice(0, k).filter((prev) => prev.kind === i.kind && prev.composite === i.composite)
        .length
    const [cn, en] = names[tool]
    i.exampleName = [cn + ' ' + number, en + ' ' + number]
    i.name = t(...i.exampleName)
  })
  return { name: t(cn, english), exampleName: [cn, english], items, groups: [] }
}
