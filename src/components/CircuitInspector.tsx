// SPDX-License-Identifier: GPL-3.0-only

import { useRef, type CSSProperties, type ReactNode } from 'react'
import { GitCommitHorizontal, RotateCcw, RotateCw, X } from 'lucide-react'
import { displayName, type T } from '../i18n/catalog'
import type { Workspace } from '../scene/history'
import {
  isCircuitComponent,
  isCircuitWire,
  type CircuitData,
  type Item,
  type Scene,
} from '../scene/model'
import {
  formatCurrent,
  formatPower,
  formatResistance,
  formatSI,
  formatVoltage,
  thermistorResistance,
  type ComponentReading,
  type JunctionBranch,
  type JunctionNode,
  type WireReading,
} from '../simulation/circuit'
import { Button } from './Controls'

type NumFn = (
  label: string,
  value: number,
  unit: string,
  run: (value: number) => void,
  min?: number,
  max?: number,
) => ReactNode

type Props = {
  item: Item
  multi: boolean
  doc: Workspace
  t: T
  num: NumFn
  update: (patch: Partial<Item>, base?: Workspace) => void
  rotate: (deg: number) => void
  reading?: ComponentReading
  wireReading?: WireReading
  hasAc?: boolean
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="section">
      <h3>{title}</h3>
      {children}
    </section>
  )
}

export function CircuitInspector({
  item,
  multi,
  doc,
  t,
  num,
  update,
  rotate,
  reading,
  wireReading,
  hasAc,
}: Props) {
  const sliderStart = useRef<Workspace | null>(null)
  const k = item.kind
  const c = item.circuit ?? {}

  function patchCircuit(patch: Partial<CircuitData>, base = doc) {
    update({ circuit: { ...c, ...patch } }, base)
  }

  if (multi) {
    return (
      <Section title={t('旋转排布', 'Orientation')}>
        <div className="circuit-rotate-row">
          <Button label={t('逆时针 90°', 'Rotate 90° CCW')} onClick={() => rotate(-90)}>
            <RotateCcw />
            <span>-90°</span>
          </Button>
          <Button label={t('顺时针 90° · R', 'Rotate 90° CW · R')} onClick={() => rotate(90)}>
            <RotateCw />
            <span>+90°</span>
          </Button>
        </div>
      </Section>
    )
  }

  if (isCircuitWire(k)) {
    return (
      <Section title={t('导线状态', 'Wire telemetry')}>
        <div className="field">
          {t('节点电势 V', 'Node voltage V')}
          <strong>{wireReading ? formatVoltage(wireReading.voltage) : '0 V'}</strong>
        </div>
        <div className="field">
          {t('导线电流 I', 'Wire current I')}
          <strong>{wireReading ? formatCurrent(Math.abs(wireReading.current)) : '0 A'}</strong>
        </div>
        <p className="subtext">
          {t(
            '导线为理想零阻导体。选中后按 Delete/Backspace 可删除此导线。',
            'Ideal zero-resistance wire. Press Delete or Backspace to remove.',
          )}
        </p>
      </Section>
    )
  }

  if (!isCircuitComponent(k)) return null

  return (
    <>
      <Section title={t('方向与旋转', 'Orientation')}>
        <div className="circuit-rotate-row">
          <span className="circuit-angle">{Math.round(((item.angle % 360) + 360) % 360)}°</span>
          <Button label={t('逆时针 90°', 'Rotate 90° CCW')} onClick={() => rotate(-90)}>
            <RotateCcw />
            <span>-90°</span>
          </Button>
          <Button label={t('顺时针 90° · R', 'Rotate 90° CW · R')} onClick={() => rotate(90)}>
            <RotateCw />
            <span>+90°</span>
          </Button>
        </div>
      </Section>

      {k === 'dcSource' && (
        <Section title={t('电源参数（含内阻）', 'DC source (with internal r)')}>
          {num(
            t('电动势 E', 'EMF E'),
            c.emf ?? 6,
            'V',
            (emf) => patchCircuit({ emf }),
            -1000,
            1000,
          )}
          {num(
            t('电源内阻 r', 'Internal r'),
            c.internalResistance ?? 1,
            'Ω',
            (internalResistance) => patchCircuit({ internalResistance }),
            0,
            1e6,
          )}
          <div className="preset-chips">
            {[
              { label: t('干电池 1.5V', '1.5V / 1Ω'), emf: 1.5, r: 1 },
              { label: t('蓄电池 6V', '6V / 1Ω'), emf: 6, r: 1 },
              { label: t('理想 6V', 'Ideal 6V'), emf: 6, r: 0 },
            ].map((p) => (
              <button
                key={p.label}
                type="button"
                aria-pressed={c.emf === p.emf && (c.internalResistance ?? 1) === p.r}
                onClick={() => patchCircuit({ emf: p.emf, internalResistance: p.r })}
              >
                {p.label}
              </button>
            ))}
          </div>
          <p className="subtext">
            {t(
              '闭合电路欧姆定律：I = E / (R + r)，路端电压 U = E − Ir。',
              'Closed-circuit Ohm’s law: I = E / (R + r), terminal U = E − Ir.',
            )}
          </p>
        </Section>
      )}

      {k === 'acSource' && (
        <Section title={t('交变电源参数', 'AC source parameters')}>
          {num(
            t('有效值 U', 'RMS voltage U'),
            c.emf ?? 12,
            'V',
            (emf) => patchCircuit({ emf }),
            0,
            1000,
          )}
          <div className="field">
            {t('峰值 Uₘ = √2 U', 'Peak Uₘ')}
            <strong>{((c.emf ?? 12) * Math.SQRT2).toFixed(2)} V</strong>
          </div>
          {num(
            t('频率 f', 'Frequency f'),
            c.frequency ?? 2,
            'Hz',
            (frequency) => patchCircuit({ frequency }),
            0.05,
            1000,
          )}
          {num(
            t('内阻 r', 'Internal r'),
            c.internalResistance ?? 0.2,
            'Ω',
            (internalResistance) => patchCircuit({ internalResistance }),
            0,
            1e5,
          )}
          {num(
            t('初相位 φ₀', 'Phase φ₀'),
            c.phase ?? 0,
            '°',
            (phase) => patchCircuit({ phase }),
            -360,
            360,
          )}
          <div className="preset-chips">
            {[
              { label: '2 Hz (演示)', f: 2 },
              { label: '10 Hz', f: 10 },
              { label: '50 Hz (市电)', f: 50 },
            ].map((p) => (
              <button
                key={p.f}
                type="button"
                aria-pressed={c.frequency === p.f}
                onClick={() => patchCircuit({ frequency: p.f })}
              >
                {p.label}
              </button>
            ))}
          </div>
        </Section>
      )}

      {k === 'resistor' && (
        <Section title={t('电阻参数', 'Resistor parameters')}>
          {num(
            t('阻值 R', 'Resistance R'),
            c.resistance ?? 10,
            'Ω',
            (resistance) => patchCircuit({ resistance }),
            0.001,
            1e9,
          )}
          <div className="preset-chips">
            {[
              { label: '10 Ω', r: 10 },
              { label: '100 Ω', r: 100 },
              { label: '1.5 kΩ', r: 1500 },
            ].map((p) => (
              <button
                key={p.r}
                type="button"
                aria-pressed={c.resistance === p.r}
                onClick={() => patchCircuit({ resistance: p.r })}
              >
                {p.label}
              </button>
            ))}
          </div>
        </Section>
      )}

      {k === 'rheostat' && (
        <Section title={t('滑动变阻器参数', 'Sliding rheostat')}>
          {num(
            t('最大阻值 Rₘₐₓ', 'Max Rₘₐₓ'),
            c.resistance ?? 50,
            'Ω',
            (resistance) => patchCircuit({ resistance }),
            0.1,
            1e8,
          )}
          <label className="field level">
            {t('滑片位置 P', 'Wiper P')}
            <input
              type="range"
              aria-label={t('滑片位置', 'Wiper position')}
              min={0}
              max={100}
              step={1}
              style={{ '--value': Math.round((c.wiper ?? 0.5) * 100) + '%' } as CSSProperties}
              value={Math.round((c.wiper ?? 0.5) * 100)}
              onPointerDown={(e) => {
                sliderStart.current = doc
                e.currentTarget.setPointerCapture(e.pointerId)
              }}
              onLostPointerCapture={() => {
                sliderStart.current = null
              }}
              onChange={(e) =>
                patchCircuit({ wiper: Number(e.target.value) / 100 }, sliderStart.current ?? doc)
              }
            />
            <output>{Math.round((c.wiper ?? 0.5) * 100)}%</output>
          </label>
          <div className="field">
            {t('左段 Rₐₚ', 'Left Rₐₚ')}
            <strong>{formatResistance((c.wiper ?? 0.5) * (c.resistance ?? 50))}</strong>
          </div>
          <div className="field">
            {t('右段 Rₚᵦ', 'Right Rₚᵦ')}
            <strong>{formatResistance((1 - (c.wiper ?? 0.5)) * (c.resistance ?? 50))}</strong>
          </div>
          <p className="subtext">
            {t(
              '仅接 A、P 端为限流式接法；同时接 A、B、P 三端即为分压式接法。也可在画布直接拖动黄色滑片。',
              'Use A+P for current-limiting mode, or A+B+P for voltage-divider mode. You can also drag the wiper directly on the canvas.',
            )}
          </p>
        </Section>
      )}

      {k === 'bulb' && (
        <Section title={t('小灯泡参数', 'Bulb parameters')}>
          {num(
            t('灯丝电阻 R', 'Filament R'),
            c.resistance ?? 10,
            'Ω',
            (resistance) => patchCircuit({ resistance }),
            0.1,
            1e6,
          )}
          {num(
            t('额定功率 P₀', 'Rated power'),
            c.ratedPower ?? 2,
            'W',
            (ratedPower) => patchCircuit({ ratedPower }),
            0.01,
            1000,
          )}
        </Section>
      )}

      {k === 'thermistor' && (
        <Section title={t('热敏电阻 (NTC 传感器)', 'NTC Thermistor')}>
          <label className="field level">
            {t('环境温度 T', 'Temp T')}
            <input
              type="range"
              aria-label={t('环境温度', 'Temperature')}
              min={-20}
              max={120}
              step={1}
              style={
                {
                  '--value': (((c.temperature ?? 25) + 20) / 140) * 100 + '%',
                } as CSSProperties
              }
              value={Math.round(c.temperature ?? 25)}
              onPointerDown={(e) => {
                sliderStart.current = doc
                e.currentTarget.setPointerCapture(e.pointerId)
              }}
              onLostPointerCapture={() => {
                sliderStart.current = null
              }}
              onChange={(e) =>
                patchCircuit({ temperature: Number(e.target.value) }, sliderStart.current ?? doc)
              }
            />
            <output>{Math.round(c.temperature ?? 25)}°C</output>
          </label>
          <div className="field">
            {t('当前阻值 R(T)', 'Live R(T)')}
            <strong>{formatResistance(thermistorResistance(item))}</strong>
          </div>
          {num(
            t('25°C 阻值 R₂₅', 'R₂₅ (25°C)'),
            c.resistance ?? 100,
            'Ω',
            (resistance) => patchCircuit({ resistance }),
            1,
            1e7,
          )}
          {num(
            t('材料常数 B', 'Beta B'),
            c.beta ?? 3500,
            'K',
            (beta) => patchCircuit({ beta }),
            500,
            10000,
          )}
        </Section>
      )}

      {k === 'switchSpst' && (
        <Section title={t('开关控制', 'Switch control')}>
          <button
            type="button"
            className={c.closed ? 'primary' : 'outline'}
            onClick={() => patchCircuit({ closed: !(c.closed ?? true) })}
          >
            {c.closed
              ? t('当前：闭合（点击断开）', 'Closed — Click to Open')
              : t('当前：断开（点击闭合）', 'Open — Click to Close')}
          </button>
          <p className="subtext">
            {t(
              '也可在画布中直接双击开关来切换通断状态。',
              'You can also double-click the switch on the canvas to toggle it.',
            )}
          </p>
        </Section>
      )}

      {k === 'switchSpdt' && (
        <Section title={t('双掷开关档位', 'SPDT throw')}>
          <div className="preset-chips two-col">
            <button
              type="button"
              aria-pressed={(c.throwIndex ?? 0) === 0}
              onClick={() => patchCircuit({ throwIndex: 0 })}
            >
              {t('拨向触点 1', 'Throw 1')}
            </button>
            <button
              type="button"
              aria-pressed={(c.throwIndex ?? 0) === 1}
              onClick={() => patchCircuit({ throwIndex: 1 })}
            >
              {t('拨向触点 2', 'Throw 2')}
            </button>
          </div>
          <p className="subtext">
            {t(
              '适合 RC 充放电、LC 电磁振荡切换或万用表多量程档位切换。双击画布中的开关可快速拨动。',
              'Ideal for RC charge/discharge, LC oscillation, or multimeter range switching. Double-click on canvas to flip.',
            )}
          </p>
        </Section>
      )}

      {k === 'capacitor' && (
        <Section title={t('电容器参数', 'Capacitor parameters')}>
          {num(
            t('电容 C', 'Capacitance C'),
            c.capacitance ?? 500,
            'µF',
            (capacitance) => patchCircuit({ capacitance }),
            0.001,
            1e7,
          )}
          {num(
            t('初始电压 U₀', 'Initial U₀'),
            c.initialVoltage ?? 0,
            'V',
            (initialVoltage) => patchCircuit({ initialVoltage }),
            -1000,
            1000,
          )}
          <p className="subtext">
            {t(
              '修改初始电压 U₀ 后点击工具栏「重置状态 (t=0)」即可从预充电状态开始振荡或放电。',
              'Click Reset (t=0) in the toolbar to apply the initial voltage U₀.',
            )}
          </p>
        </Section>
      )}

      {k === 'inductor' && (
        <Section title={t('电感线圈参数（选择性必修）', 'Inductor parameters')}>
          {num(
            t('自感系数 L', 'Inductance L'),
            c.inductance ?? 500,
            'mH',
            (inductance) => patchCircuit({ inductance }),
            0.001,
            1e6,
          )}
          {num(
            t('线圈内阻 rₗ', 'Winding rₗ'),
            c.resistance ?? 0.5,
            'Ω',
            (resistance) => patchCircuit({ resistance }),
            0,
            1e5,
          )}
          <p className="subtext">
            {t(
              '将线圈内阻设为 0 Ω 可构建无阻尼理想 LC 振荡；设为较小阻值可演示断电自感灯泡闪亮。',
              'Set winding resistance to 0 Ω for ideal LC oscillation, or small non-zero r for self-induction demos.',
            )}
          </p>
        </Section>
      )}

      {(k === 'diode' || k === 'bridgeRectifier') && (
        <Section
          title={
            k === 'bridgeRectifier'
              ? t('全波整流桥参数 (D1–D4)', 'Bridge rectifier (D1–D4)')
              : t('二极管参数', 'Diode parameters')
          }
        >
          {num(
            t('正向压降 U_f', 'Forward U_f'),
            c.forwardVoltage ?? 0.7,
            'V',
            (forwardVoltage) => patchCircuit({ forwardVoltage }),
            0,
            10,
          )}
          {num(
            t('导通电阻 R_on', 'On resistance'),
            c.resistance ?? 0.5,
            'Ω',
            (resistance) => patchCircuit({ resistance }),
            0.05,
            1000,
          )}
          {k === 'bridgeRectifier' && (
            <p className="subtext">
              {t(
                '上下引脚 (~1, ~2) 接交流输入，右引脚 (+) 为直流正极，左引脚 (−) 为直流负极。正半周 D2、D3 导通，负半周 D1、D4 导通。',
                'Top/bottom pins (~1, ~2) take AC input; right (+) and left (−) output full-wave rectified DC.',
              )}
            </p>
          )}
        </Section>
      )}

      {k === 'transformer' && (
        <Section title={t('理想变压器参数', 'Ideal transformer')}>
          {num(
            t('原线圈匝数 n₁', 'Primary n₁'),
            c.primaryTurns ?? 200,
            t('匝', 'T'),
            (primaryTurns) => patchCircuit({ primaryTurns }),
            1,
            1e6,
          )}
          {num(
            t('副线圈匝数 n₂', 'Secondary n₂'),
            c.secondaryTurns ?? 100,
            t('匝', 'T'),
            (secondaryTurns) => patchCircuit({ secondaryTurns }),
            1,
            1e6,
          )}
          <div className="field">
            {t('匝数比 n₁ : n₂', 'Turns ratio')}
            <strong>
              {((c.primaryTurns ?? 200) / Math.max(1, c.secondaryTurns ?? 100)).toFixed(2)} : 1
            </strong>
          </div>
          <p className="subtext">
            {t(
              '满足 U₁/U₂ = n₁/n₂、I₁/I₂ = n₂/n₁ 及 P₁ = P₂。',
              'Follows U₁/U₂ = n₁/n₂, I₁/I₂ = n₂/n₁ and P₁ = P₂.',
            )}
          </p>
        </Section>
      )}

      {k === 'galvanometer' && (
        <Section title={t('灵敏表头 (G) · 万用表改装', 'Galvanometer (DIY Multimeter)')}>
          {num(
            t('满偏电流 I_g', 'Full-scale I_g'),
            c.fullScaleCurrent ?? 1,
            'mA',
            (fullScaleCurrent) => patchCircuit({ fullScaleCurrent }),
            0.01,
            1000,
          )}
          {num(
            t('表头内阻 R_g', 'Internal R_g'),
            c.resistance ?? 100,
            'Ω',
            (resistance) => patchCircuit({ resistance }),
            0.1,
            1e6,
          )}
          <div className="field">
            {t('满偏电压 U_g = I_g R_g', 'Full-scale U_g')}
            <strong>
              {formatVoltage((c.fullScaleCurrent ?? 1) * 1e-3 * (c.resistance ?? 100))}
            </strong>
          </div>
          <label className="field">
            {t('零刻度位置', 'Zero scale')}
            <select
              value={c.centerZero ? 'center' : 'left'}
              onChange={(e) => patchCircuit({ centerZero: e.target.value === 'center' })}
            >
              <option value="left">{t('左侧零刻度 (0 ~ I_g)', 'Left zero (0 to I_g)')}</option>
              <option value="center">{t('中央零刻度 (−I_g ~ +I_g)', 'Center zero (±I_g)')}</option>
            </select>
          </label>
          <p className="subtext">
            {t(
              '串联分压电阻可改装电压表，并联分流电阻可改装电流表，串联电池与调零变阻器即可自制欧姆表！',
              'Add a series resistor to build a voltmeter, a shunt resistor for an ammeter, or a battery + rheostat for an ohmmeter.',
            )}
          </p>
        </Section>
      )}

      {k === 'ammeter' && (
        <Section title={t('电流表参数', 'Ammeter parameters')}>
          {num(
            t('电流表内阻 r_A', 'Internal r_A'),
            c.resistance ?? 0.01,
            'Ω',
            (resistance) => patchCircuit({ resistance }),
            0,
            1e4,
          )}
          <div className="preset-chips two-col">
            <button
              type="button"
              aria-pressed={(c.resistance ?? 0.01) <= 0.02}
              onClick={() => patchCircuit({ resistance: 0.01 })}
            >
              {t('理想表 0.01Ω', 'Ideal 0.01Ω')}
            </button>
            <button
              type="button"
              aria-pressed={c.resistance === 0.5}
              onClick={() => patchCircuit({ resistance: 0.5 })}
            >
              {t('有内阻 0.5Ω', 'Real 0.5Ω')}
            </button>
          </div>
        </Section>
      )}

      {k === 'voltmeter' && (
        <Section title={t('电压表参数', 'Voltmeter parameters')}>
          {num(
            t('电压表内阻 r_V', 'Internal r_V'),
            c.resistance ?? 1e7,
            'Ω',
            (resistance) => patchCircuit({ resistance }),
            1,
            1e10,
          )}
          <div className="preset-chips two-col">
            <button
              type="button"
              aria-pressed={(c.resistance ?? 1e7) >= 1e6}
              onClick={() => patchCircuit({ resistance: 1e7 })}
            >
              {t('理想表 10MΩ', 'Ideal 10MΩ')}
            </button>
            <button
              type="button"
              aria-pressed={c.resistance === 3000}
              onClick={() => patchCircuit({ resistance: 3000 })}
            >
              {t('有内阻 3kΩ', 'Real 3kΩ')}
            </button>
          </div>
        </Section>
      )}

      {k !== 'ground' && reading && (
        <Section title={t('实时测量读数', 'Live telemetry')}>
          <div className="field">
            {k === 'dcSource' || k === 'acSource'
              ? t('路端电压 U', 'Terminal U')
              : k === 'transformer'
                ? t('原线圈电压 U₁', 'Primary U₁')
                : k === 'bridgeRectifier'
                  ? t('直流输出电压 U_DC', 'DC output U_DC')
                  : t('两端电压 U', 'Voltage U')}
            <strong>{formatVoltage(reading.voltage)}</strong>
          </div>
          <div className="field">
            {k === 'transformer'
              ? t('原线圈电流 I₁', 'Primary I₁')
              : k === 'bridgeRectifier'
                ? t('直流输出电流 I_DC', 'DC output I_DC')
                : t('通过电流 I', 'Current I')}
            <strong>{formatCurrent(reading.current)}</strong>
          </div>
          {hasAc && (
            <>
              <div className="field">
                {t('电压有效值 U_rms', 'Voltage RMS')}
                <strong>{formatVoltage(reading.vRms)}</strong>
              </div>
              <div className="field">
                {t('电流有效值 I_rms', 'Current RMS')}
                <strong>{formatCurrent(reading.iRms)}</strong>
              </div>
            </>
          )}
          <div className="field">
            {k === 'dcSource' || k === 'acSource'
              ? t('输出功率 P_出', 'Output P')
              : t('瞬时功率 P', 'Power P')}
            <strong>{formatPower(reading.outputPower ?? reading.power)}</strong>
          </div>

          {k === 'dcSource' && reading.totalPower !== undefined && (
            <>
              <div className="field">
                {t('内电压 U_内 = Ir', 'Internal drop Ir')}
                <strong>{formatVoltage((c.internalResistance ?? 1) * reading.current)}</strong>
              </div>
              <div className="field">
                {t('KVL 校验 U_外 + U_内', 'KVL U_ext + Ir')}
                <strong>
                  {formatVoltage(reading.voltage + (c.internalResistance ?? 1) * reading.current)}
                </strong>
              </div>
              <div className="field">
                {t('电源总功率 P_总 = EI', 'Total P = EI')}
                <strong>{formatPower(reading.totalPower)}</strong>
              </div>
              {reading.efficiency !== undefined && (
                <div className="field">
                  {t('电源效率 η = U/E', 'Efficiency η')}
                  <strong>{(reading.efficiency * 100).toFixed(1)}%</strong>
                </div>
              )}
            </>
          )}

          {k === 'rheostat' && (
            <>
              <div className="field">
                {t('右段电压 Uₚᵦ', 'Right Uₚᵦ')}
                <strong>{formatVoltage(reading.secondaryVoltage ?? 0)}</strong>
              </div>
              <div className="field">
                {t('右段电流 Iₚᵦ', 'Right Iₚᵦ')}
                <strong>{formatCurrent(reading.secondaryCurrent ?? 0)}</strong>
              </div>
            </>
          )}

          {k === 'capacitor' && (
            <>
              <div className="field">
                {t('带电量 Q = CU', 'Charge Q')}
                <strong>{formatSI(reading.charge ?? 0, 'C', 2)}</strong>
              </div>
              <div className="field">
                {t('电场能 E_C = ½CU²', 'Energy E_C')}
                <strong>{formatSI(reading.energy ?? 0, 'J', 2)}</strong>
              </div>
            </>
          )}

          {k === 'inductor' && (
            <>
              <div className="field">
                {t('自感电动势 e_L', 'Self-EMF e_L')}
                <strong>{formatVoltage(reading.selfEmf ?? 0)}</strong>
              </div>
              <div className="field">
                {t('磁场能 E_L = ½LI²', 'Energy E_L')}
                <strong>{formatSI(reading.energy ?? 0, 'J', 2)}</strong>
              </div>
            </>
          )}

          {k === 'bridgeRectifier' && (
            <>
              <div className="field">
                {t('交流输入电压 U_AC', 'AC input U_AC')}
                <strong>{formatVoltage(reading.secondaryVoltage ?? 0)}</strong>
              </div>
              <div className="field">
                {t('当前导通臂', 'Active diodes')}
                <strong>
                  {reading.bridgeDiodes
                    ? ['D1', 'D2', 'D3', 'D4']
                        .filter((_, idx) => reading.bridgeDiodes![idx])
                        .join('、') || t('截止', 'Off')
                    : '—'}
                </strong>
              </div>
            </>
          )}

          {k === 'transformer' && (
            <>
              <div className="field">
                {t('副线圈电压 U₂', 'Secondary U₂')}
                <strong>{formatVoltage(reading.secondaryVoltage ?? 0)}</strong>
              </div>
              <div className="field">
                {t('副线圈电流 I₂', 'Secondary I₂')}
                <strong>{formatCurrent(reading.secondaryCurrent ?? 0)}</strong>
              </div>
            </>
          )}

          {k === 'galvanometer' && reading.deflection !== undefined && (
            <div className="field">
              {t('指针偏转 (I / I_g)', 'Deflection')}
              <strong style={reading.overloaded ? { color: '#ff6474' } : undefined}>
                {(reading.deflection * 100).toFixed(1)}%
                {reading.overloaded ? ` (${t('满偏过载!', 'Overload!')})` : ''}
              </strong>
            </div>
          )}
        </Section>
      )}
    </>
  )
}

function branchLabel(b: JunctionBranch, scene: Scene, t: T): string {
  if (b.componentId) {
    const item = scene.items.find((i) => i.id === b.componentId)
    if (item) return `${displayName(item, t)}${b.pinLabel ? ` (${b.pinLabel})` : ''}`
  }
  if (Math.abs(b.dx) >= Math.abs(b.dy)) {
    return b.dx > 0 ? t('右侧支路', 'Right branch') : t('左侧支路', 'Left branch')
  }
  return b.dy > 0 ? t('下方支路', 'Bottom branch') : t('上方支路', 'Top branch')
}

export function JunctionKclInspector({
  node,
  scene,
  t,
  onClear,
}: {
  node: JunctionNode
  scene: Scene
  t: T
  onClear: () => void
}) {
  const inflows = node.branches.filter((b) => b.current > 1e-7)
  const outflows = node.branches.filter((b) => b.current < -1e-7)
  const zeroBranches = node.branches.filter((b) => Math.abs(b.current) <= 1e-7)

  return (
    <>
      <div className="identity">
        <div className="item-icon">
          <GitCommitHorizontal />
        </div>
        <div className="junction-title">
          <strong>{t('导线结合点 (KCL)', 'Wire Junction (KCL)')}</strong>
          <small>
            ({Math.round(node.pos.x)}, {Math.round(node.pos.y)}) mm · {node.branches.length}{' '}
            {t('条支路', 'branches')}
          </small>
        </div>
        <Button label={t('取消选中节点', 'Clear node selection')} onClick={onClear}>
          <X />
        </Button>
      </div>

      <Section title={t('节点电势', 'Node potential')}>
        <div className="field">
          {t('节点电势 V', 'Potential V')}
          <strong>{formatVoltage(node.voltage)}</strong>
        </div>
      </Section>

      <Section title={t('流入电流 (∑I_入)', 'Inflow currents (∑I_in)')}>
        {inflows.length === 0 ? (
          <p className="subtext">{t('当前无流入电流', 'No inflow current')}</p>
        ) : (
          inflows.map((b) => (
            <div className="field kcl-row kcl-in" key={b.id}>
              <span>{branchLabel(b, scene, t)}</span>
              <strong>+{formatCurrent(b.current)}</strong>
            </div>
          ))
        )}
      </Section>

      <Section title={t('流出电流 (∑I_出)', 'Outflow currents (∑I_out)')}>
        {outflows.length === 0 ? (
          <p className="subtext">{t('当前无流出电流', 'No outflow current')}</p>
        ) : (
          outflows.map((b) => (
            <div className="field kcl-row kcl-out" key={b.id}>
              <span>{branchLabel(b, scene, t)}</span>
              <strong>−{formatCurrent(-b.current)}</strong>
            </div>
          ))
        )}
        {zeroBranches.map((b) => (
          <div className="field kcl-row" key={b.id}>
            <span>{branchLabel(b, scene, t)}</span>
            <strong>0 A</strong>
          </div>
        ))}
      </Section>

      <Section title={t('基尔霍夫电流定律校验 (KCL)', 'Kirchhoff Current Law (KCL)')}>
        <div className="field">
          {t('总流入 ∑I_入', 'Total in ∑I_in')}
          <strong className="kcl-in-val">{formatCurrent(node.totalIn)}</strong>
        </div>
        <div className="field">
          {t('总流出 ∑I_出', 'Total out ∑I_out')}
          <strong className="kcl-out-val">{formatCurrent(node.totalOut)}</strong>
        </div>
        <div className="field">
          {t('净电流 |∑I_入 − ∑I_出|', 'Net |∑I_in − ∑I_out|')}
          <strong>{formatCurrent(node.kclResidual)} ✓</strong>
        </div>
        <p className="subtext">
          {t(
            '任意电路节点在任一时刻，流入节点的电流总和等于流出节点的电流总和（∑I_入 = ∑I_出）。',
            'At any junction node, the sum of currents entering equals the sum of currents leaving (∑I_in = ∑I_out).',
          )}
        </p>
      </Section>
    </>
  )
}
