// SPDX-License-Identifier: GPL-3.0-only

import type { Named, Mode, Tool } from '../scene/model'

export type T = (zh: string, en: string) => string
export const zh: T = (s) => s
export const en: T = (_, s) => s

export const names: Record<Tool | Mode, [string, string]> = {
  optical: ['几何光学', 'Optics'],
  electromagnetic: ['静电磁场', 'Electromagnetics'],
  gravitational: ['平面引力场', 'Gravity'],
  circuit: ['闭合电路', 'Circuits'],
  select: ['选择与移动', 'Select and move'],
  pan: ['平移画布', 'Pan'],
  delete: ['删除元件', 'Erase'],
  pointSource: ['点光源', 'Point source'],
  beam: ['平行光源', 'Parallel beam'],
  whitePoint: ['复色点光源', 'Color point'],
  whiteBeam: ['复色平行光', 'Color beam'],
  circleGlass: ['圆形玻璃', 'Glass disk'],
  prism: ['三棱镜', 'Prism'],
  slab: ['玻璃砖', 'Glass slab'],
  circleBlocker: ['圆形遮光片', 'Disk stop'],
  transmissionGrating: ['透射光栅', 'Transmission grating'],
  mirror: ['平面镜', 'Mirror'],
  splitter: ['分光镜', 'Beam splitter'],
  concaveMirror: ['凹面镜', 'Concave mirror'],
  convexMirror: ['凸面镜', 'Convex mirror'],
  screen: ['光屏', 'Screen'],
  aperture: ['光阑', 'Aperture'],
  grating: ['反射光栅', 'Reflection grating'],
  concaveGrating: ['凹面光栅', 'Curved grating'],
  convexLens: ['凸透镜', 'Convex lens'],
  concaveLens: ['凹透镜', 'Concave lens'],
  charge: ['点电荷', 'Charge'],
  plate: ['带电平板', 'Plate'],
  wire: ['平面导线', 'Wire'],
  verticalWire: ['垂直导线', 'Vertical wire'],
  loop: ['平面线圈', 'Loop'],
  verticalLoop: ['垂直线圈', 'Vertical loop'],
  mass: ['均匀质点', 'Uniform mass'],
  circuitWire: ['导线', 'Wire'],
  dcSource: ['直流电源', 'DC source'],
  acSource: ['交流电源', 'AC source'],
  ground: ['接地端', 'Ground'],
  resistor: ['定值电阻', 'Resistor'],
  rheostat: ['滑动变阻器', 'Rheostat'],
  bulb: ['小灯泡', 'Bulb'],
  thermistor: ['热敏电阻', 'Thermistor'],
  switchSpst: ['单刀开关', 'SPST switch'],
  switchSpdt: ['双掷开关', 'SPDT switch'],
  capacitor: ['电容器', 'Capacitor'],
  inductor: ['电感线圈', 'Inductor'],
  diode: ['二极管', 'Diode'],
  bridgeRectifier: ['整流桥', 'Bridge rectifier'],
  transformer: ['理想变压器', 'Transformer'],
  galvanometer: ['表头 (G)', 'Galvanometer'],
  ammeter: ['电流表 (A)', 'Ammeter'],
  voltmeter: ['电压表 (V)', 'Voltmeter'],
}
export const palette: Record<Mode, [string, string, Tool[]][]> = {
  optical: [
    ['光源', 'Sources', ['pointSource', 'beam', 'whitePoint', 'whiteBeam']],
    [
      '透镜与反射镜',
      'Lenses & mirrors',
      ['convexLens', 'concaveLens', 'mirror', 'splitter', 'concaveMirror', 'convexMirror'],
    ],
    ['折射介质', 'Glass', ['prism', 'slab', 'circleGlass']],
    [
      '光阑与光栅',
      'Stops & gratings',
      ['screen', 'aperture', 'circleBlocker', 'grating', 'transmissionGrating', 'concaveGrating'],
    ],
  ],
  electromagnetic: [
    ['电荷与导体', 'Charges & conductors', ['charge', 'plate']],
    ['载流导线', 'Conductors', ['wire', 'verticalWire']],
    ['圆形电流', 'Current loops', ['loop', 'verticalLoop']],
  ],
  gravitational: [['质点模型', 'Mass bodies', ['mass']]],
  circuit: [
    ['连线与电源', 'Wiring & sources', ['circuitWire', 'dcSource', 'acSource', 'ground']],
    [
      '电阻与开关',
      'Resistors & switches',
      ['resistor', 'rheostat', 'bulb', 'thermistor', 'switchSpst', 'switchSpdt'],
    ],
    [
      '储能与选择性必修',
      'Reactive & AC',
      ['capacitor', 'inductor', 'diode', 'bridgeRectifier', 'transformer'],
    ],
    ['表头与仪表', 'Meters & head', ['galvanometer', 'ammeter', 'voltmeter']],
  ],
}
export function nextName(base: string, items: { name: string }[]) {
  const used = new Set(items.map((i) => i.name))
  let index = 1
  while (used.has(base + ' ' + index)) index++
  return base + ' ' + index
}

// Only built-in names follow the interface language. Never translate a
// user's document name, custom element name or text imported from disk.
export const displayName = (value: Named, t: T) =>
  value.exampleName ? t(...value.exampleName) : value.name
