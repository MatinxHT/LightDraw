// SPDX-License-Identifier: GPL-3.0-only

import { names, type T } from '../i18n/catalog'
import { add, makeItem, point, polar, sub, type Item, type Mode, type Scene } from './model'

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
