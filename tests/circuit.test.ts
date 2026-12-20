// SPDX-License-Identifier: GPL-3.0-only

import { describe, expect, it } from 'vitest'
import { zh } from '../src/i18n/catalog'
import { example, examples } from '../src/scene/examples'
import { makeItem, point } from '../src/scene/model'
import { parseScene, serializeScene } from '../src/scene/scene'
import { moveCircuitSelection, toggleSwitchItem } from '../src/canvas/circuitInteraction'
import {
  createCircuitState,
  stepCircuitSimulation,
  thermistorResistance,
} from '../src/simulation/circuit'

describe('Closed-circuit physics simulation', () => {
  it("solves closed-circuit Ohm's law with internal resistance (E=6V, r=1Ω, Rext=11Ω)", () => {
    const scene = example('circuit', 0, zh)
    const state = createCircuitState(scene.items)
    const source = scene.items.find((i) => i.kind === 'dcSource')!
    const ammeter = scene.items.find((i) => i.kind === 'ammeter')!
    const voltmeter = scene.items.find((i) => i.kind === 'voltmeter')!

    const sRead = state.readings.get(source.id)!
    const aRead = state.readings.get(ammeter.id)!
    const vRead = state.readings.get(voltmeter.id)!

    // R_total = r(1) + R0(2) + R_ap(0.45 * 20 = 9) + rA(0.01) = 12.01 Ω
    // I = 6 / 12.01 ≈ 0.4996 A, U_terminal = E - Ir ≈ 5.5004 V
    expect(aRead.current).toBeCloseTo(6 / 12.01, 3)
    expect(vRead.voltage).toBeCloseTo(6 - (6 / 12.01) * 1, 3)
    expect(sRead.efficiency).toBeCloseTo(vRead.voltage / 6, 3)
  })

  it('simulates DIY ohmmeter built from galvanometer: 50% at mid-resistance and 100% when shorted', () => {
    const scene = example('circuit', 1, zh)
    const state = createCircuitState(scene.items)
    const galv = scene.items.find((i) => i.kind === 'galvanometer')!
    const spdt = scene.items.find((i) => i.kind === 'switchSpdt')!

    // Throw 1: measuring Rx = 1500 Ω (equals internal R_mid = 1 + 100 + 1399 = 1500 Ω)
    const midRead = state.readings.get(galv.id)!
    expect(midRead.current).toBeCloseTo(0.0005, 5)
    expect(midRead.deflection).toBeCloseTo(0.5, 2)
    expect(midRead.overloaded).toBe(false)

    // Flip SPDT to throw 0: short-circuit zero-adjustment -> exact 100% full scale (1.0 mA)
    const shorted = toggleSwitchItem(scene, spdt.id)!
    stepCircuitSimulation(state, shorted.items, 1e-4, false)
    const fullRead = state.readings.get(galv.id)!
    expect(fullRead.current).toBeCloseTo(0.001, 5)
    expect(fullRead.deflection).toBeCloseTo(1.0, 2)
    expect(fullRead.overloaded).toBe(false)
  })

  it('sweeps bulb voltage from ~0V to full terminal voltage in voltage-divider rheostat mode', () => {
    const scene = example('circuit', 2, zh)
    const rheo = scene.items.find((i) => i.kind === 'rheostat')!
    const bulb = scene.items.find((i) => i.kind === 'bulb')!

    const evalAtWiper = (wiper: number) => {
      const items = scene.items.map((i) =>
        i.id === rheo.id ? { ...i, circuit: { ...i.circuit, wiper } } : i,
      )
      const st = createCircuitState(items)
      return Math.abs(st.readings.get(bulb.id)!.voltage)
    }

    const vLow = evalAtWiper(0)
    const vMid = evalAtWiper(0.5)
    const vHigh = evalAtWiper(1)

    expect(vLow).toBeLessThan(0.01)
    expect(vMid).toBeGreaterThan(1.5)
    expect(vHigh).toBeGreaterThan(5.0)
    expect(vHigh).toBeLessThan(6.0)
  })

  it('demonstrates RL self-induction flash when switch opens', () => {
    const scene = example('circuit', 3, zh)
    const state = createCircuitState(scene.items)
    const sw = scene.items.find((i) => i.kind === 'switchSpst')!
    const bulb = scene.items.find((i) => i.kind === 'bulb')!

    // Let inductor reach DC steady state (L/rL = 0.8 / 4 = 0.2 s -> advance 2.5 s)
    for (let k = 0; k < 250; k++) {
      stepCircuitSimulation(state, scene.items, 0.01, true)
    }
    const steadyBulbPower = Math.abs(state.readings.get(bulb.id)!.power)
    expect(steadyBulbPower).toBeGreaterThan(1.0)
    expect(steadyBulbPower).toBeLessThan(2.0)

    // Open the switch: inductor current (~1.3A) is forced through the 20Ω bulb -> flash!
    const opened = toggleSwitchItem(scene, sw.id)!
    stepCircuitSimulation(state, opened.items, 0.002, true)
    const flashBulbPower = Math.abs(state.readings.get(bulb.id)!.power)
    expect(flashBulbPower).toBeGreaterThan(steadyBulbPower * 10)
  })

  it('oscillates cleanly in an LC circuit with expected period and energy exchange', () => {
    const scene = example('circuit', 4, zh)
    const state = createCircuitState(scene.items)
    const cap = scene.items.find((i) => i.kind === 'capacitor')!
    const ind = scene.items.find((i) => i.kind === 'inductor')!

    // C = 500 µF, L = 500 mH => T = 2π√(LC) ≈ 0.09935 s, T/4 ≈ 0.02484 s
    const quarterT = (Math.PI / 2) * Math.sqrt(500e-6 * 500e-3)
    const steps = 100
    for (let k = 0; k < steps; k++) {
      stepCircuitSimulation(state, scene.items, quarterT / steps, true)
    }
    const capAtQuarter = state.readings.get(cap.id)!
    const indAtQuarter = state.readings.get(ind.id)!

    // At t = T/4, capacitor voltage crosses ~0 V while inductor current reaches peak (~0.185 A)
    expect(Math.abs(capAtQuarter.voltage)).toBeLessThan(0.5)
    expect(Math.abs(indAtQuarter.current)).toBeGreaterThan(0.15)

    // Advance another T/4 -> capacitor voltage reverses polarity (negative!)
    for (let k = 0; k < steps; k++) {
      stepCircuitSimulation(state, scene.items, quarterT / steps, true)
    }
    expect(state.readings.get(cap.id)!.voltage).toBeLessThan(-4.5)
  })

  it('steps down AC voltage in ideal transformer and half-wave rectifies via diode', () => {
    const scene = example('circuit', 5, zh)
    const state = createCircuitState(scene.items)
    const trans = scene.items.find((i) => i.kind === 'transformer')!
    const load = scene.items.find((i) => i.kind === 'resistor')!

    let maxPosLoadV = -Infinity
    let minNegLoadV = Infinity
    let maxPriV = 0
    let maxSecV = 0
    // Simulate 1 full 2Hz cycle (0.5 s)
    for (let k = 0; k < 200; k++) {
      stepCircuitSimulation(state, scene.items, 0.5 / 200, true)
      const tr = state.readings.get(trans.id)!
      const lr = state.readings.get(load.id)!
      maxPriV = Math.max(maxPriV, Math.abs(tr.voltage))
      maxSecV = Math.max(maxSecV, Math.abs(tr.secondaryVoltage ?? 0))
      maxPosLoadV = Math.max(maxPosLoadV, lr.voltage)
      minNegLoadV = Math.min(minNegLoadV, lr.voltage)
    }

    // 2:1 step-down transformer
    expect(maxPriV / maxSecV).toBeCloseTo(2.0, 1)
    // Diode conducts on positive half-cycle (~6*sqrt(2) - 0.7 ≈ 7.7 V) and blocks negative (~0 V)
    expect(maxPosLoadV).toBeGreaterThan(6.5)
    expect(minNegLoadV).toBeGreaterThan(-0.05)
  })

  it('computes decreasing NTC thermistor resistance as temperature rises', () => {
    const cold = {
      ...makeItem('thermistor', point(0, 0)),
      circuit: { resistance: 100, temperature: 0, beta: 3500 },
    }
    const room = {
      ...makeItem('thermistor', point(0, 0)),
      circuit: { resistance: 100, temperature: 25, beta: 3500 },
    }
    const hot = {
      ...makeItem('thermistor', point(0, 0)),
      circuit: { resistance: 100, temperature: 80, beta: 3500 },
    }
    expect(thermistorResistance(room)).toBeCloseTo(100, 4)
    expect(thermistorResistance(cold)).toBeGreaterThan(250)
    expect(thermistorResistance(hot)).toBeLessThan(20)
  })

  it('rubber-bands connected wires when moving a component and stays electrically connected', () => {
    const scene = example('circuit', 0, zh)
    const resistor = scene.items.find((i) => i.kind === 'resistor')!
    const ammeter = scene.items.find((i) => i.kind === 'ammeter')!

    const moved = moveCircuitSelection(scene, [resistor.id], point(0, -40))
    const state = createCircuitState(moved.items)
    // Circuit must remain closed with the exact same current!
    expect(state.readings.get(ammeter.id)!.current).toBeCloseTo(6 / 12.01, 3)
  })

  it('round-trips all circuit example scenes cleanly through JSON serialization', () => {
    for (let idx = 0; idx < examples.circuit.length; idx++) {
      const original = example('circuit', idx, zh)
      const json = serializeScene(original, 'circuit')
      const parsed = parseScene(json, 'circuit')
      expect(parsed.items.length).toBe(original.items.length)
      const stOrig = createCircuitState(original.items)
      const stParsed = createCircuitState(parsed.items)
      expect(stParsed.telemetry.nodeCount).toBe(stOrig.telemetry.nodeCount)
      expect(stParsed.telemetry.componentCount).toBe(stOrig.telemetry.componentCount)
    }
  })

  it('satisfies KCL (ΣI_in = ΣI_out) at every solid wire junction and KVL (U_ext + Ir = E) around loops', () => {
    for (const idx of [0, 1, 2, 3]) {
      const scene = example('circuit', idx, zh)
      const state = createCircuitState(scene.items)
      if (idx === 3) {
        // Let RL reach steady-ish current
        for (let k = 0; k < 50; k++) stepCircuitSimulation(state, scene.items, 0.01, true)
      }
      // Example 1 (DIY Ohmmeter) has 1 T-junction (SPDT splits internally); examples 0, 2, 3 have >= 2
      expect(state.junctionNodes.length).toBeGreaterThanOrEqual(idx === 1 ? 1 : 2)
      for (const jn of state.junctionNodes) {
        expect(jn.branches.length).toBeGreaterThanOrEqual(3)
        expect(jn.kclResidual).toBeLessThan(1e-6)
        expect(jn.totalIn).toBeCloseTo(jn.totalOut, 6)
      }
      // KVL on DC source: U_terminal + I * r = E
      const source = scene.items.find((i) => i.kind === 'dcSource')
      if (source) {
        const sr = state.readings.get(source.id)!
        const r = source.circuit?.internalResistance ?? 1
        const emf = source.circuit?.emf ?? 6
        expect(sr.voltage + sr.current * r).toBeCloseTo(emf, 5)
      }
    }
  })

  it('detects unconnected crossing wires (虚接) as bridge jumps without shorting them electrically', () => {
    // Two independent closed circuits whose wires cross at (0, 0) without a junction vertex
    const src1 = {
      ...makeItem('dcSource', point(-120, 0)),
      angle: 90,
      circuit: { emf: 10, internalResistance: 0 },
    }
    const res1 = { ...makeItem('resistor', point(120, 0)), angle: 90, circuit: { resistance: 10 } }
    // Horizontal wire crossing through (0, 0)
    const w1a = {
      ...makeItem('circuitWire', point(-120, -40), point(120, -40)),
      circuit: { wirePoints: [point(-120, 0), point(120, 0)] },
    }
    const w1b = {
      ...makeItem('circuitWire', point(-120, 40), point(120, 40)),
      circuit: { wirePoints: [point(-120, 120), point(120, 120)] },
    }

    // Second independent vertical wire crossing (0, 0) from (0, -80) to (0, 80)
    const src2 = {
      ...makeItem('dcSource', point(0, -120)),
      angle: 0,
      circuit: { emf: 4, internalResistance: 0 },
    }
    const res2 = { ...makeItem('resistor', point(0, 160)), angle: 0, circuit: { resistance: 4 } }
    const w2a = {
      ...makeItem('circuitWire', point(-40, -120), point(-40, 160)),
      circuit: { wirePoints: [point(-40, -80), point(0, -80), point(0, 80), point(-40, 80)] },
    }
    const w2b = {
      ...makeItem('circuitWire', point(40, -120), point(40, 160)),
      circuit: { wirePoints: [point(200, -120), point(200, 160)] },
    }

    const items = [src1, res1, w1a, w1b, src2, res2, w2a, w2b]
    const state = createCircuitState(items)

    // Must detect the crossing at (0, 0) for jump-arc rendering!
    expect(state.wireCrossings.length).toBeGreaterThanOrEqual(1)
    expect(state.wireCrossings.some((c) => Math.hypot(c.pos.x, c.pos.y) < 1)).toBe(true)
    // And the two circuits must remain electrically isolated (10V/10Ω = 1A, 4V/4Ω = 1A)!
    expect(Math.abs(state.readings.get(res1.id)!.current)).toBeCloseTo(1.0, 3)
    expect(Math.abs(state.readings.get(res2.id)!.current)).toBeCloseTo(1.0, 3)
  })

  it('performs full-wave AC bridge rectification on both half-cycles and detects the AC-return crossing arc', () => {
    const scene = example('circuit', 6, zh)
    const state = createCircuitState(scene.items)
    const load = scene.items.find((i) => i.kind === 'resistor')!

    // Bridge layout has an unconnected crossing at (-240, 120) -> semicircular jump arc!
    expect(state.wireCrossings.some((c) => Math.hypot(c.pos.x + 240, c.pos.y - 120) < 1)).toBe(true)

    // Sample peak load voltage during first half-cycle (t ∈ [0, 0.25s]) and second half-cycle (t ∈ [0.25, 0.5s])
    let peakFirstHalf = -Infinity
    let peakSecondHalf = -Infinity
    let minLoadV = Infinity
    for (let k = 0; k < 200; k++) {
      stepCircuitSimulation(state, scene.items, 0.5 / 200, true)
      const vLoad = state.readings.get(load.id)!.voltage
      if (state.time <= 0.25) peakFirstHalf = Math.max(peakFirstHalf, vLoad)
      else peakSecondHalf = Math.max(peakSecondHalf, vLoad)
      minLoadV = Math.min(minLoadV, vLoad)
    }

    // Both AC half-cycles produce positive ~10√2 - 1.4 ≈ 12.6 V peaks across load!
    expect(peakFirstHalf).toBeGreaterThan(11.5)
    expect(peakSecondHalf).toBeGreaterThan(11.5)
    expect(minLoadV).toBeGreaterThan(-0.05)

    // Verify exact KCL at every junction in the bridge
    for (const jn of state.junctionNodes) {
      expect(jn.kclResidual).toBeLessThan(1e-5)
    }
  })

  it('measures dry-cell EMF & internal resistance with SPDT switch comparing voltmeter outer vs inner connection', () => {
    const scene = example('circuit', 7, zh)
    const state = createCircuitState(scene.items)
    const ammeter = scene.items.find((i) => i.kind === 'ammeter')!
    const voltmeter = scene.items.find((i) => i.kind === 'voltmeter')!
    const spdt = scene.items.find((i) => i.kind === 'switchSpdt')!
    const rheo = scene.items.find((i) => i.kind === 'rheostat')!

    // Throw 0 (outer connection relative to battery): U_V directly across battery terminals
    const i1 = state.readings.get(ammeter.id)!.current
    const u1 = state.readings.get(voltmeter.id)!.voltage
    // Change rheostat wiper from 0.25 (5Ω) to 0.75 (15Ω) to compute measured r = -ΔU/ΔI
    const itemsHigh = scene.items.map((i) =>
      i.id === rheo.id ? { ...i, circuit: { ...i.circuit, wiper: 0.75 } } : i,
    )
    const stHigh = createCircuitState(itemsHigh)
    const i2 = stHigh.readings.get(ammeter.id)!.current
    const u2 = stHigh.readings.get(voltmeter.id)!.voltage
    const rMeasuredOuter = (u2 - u1) / (i1 - i2)
    // With real voltmeter (3 kΩ), outer connection yields r_meas ≈ r_true = 1.2 Ω (slightly less due to V shunt)
    expect(rMeasuredOuter).toBeGreaterThan(1.15)
    expect(rMeasuredOuter).toBeLessThan(1.201)

    // Throw 1 (inner connection): voltmeter reads after ammeter (rA = 0.5 Ω), so U_V drops by I * rA
    const innerScene = toggleSwitchItem(scene, spdt.id)!
    const stInner = createCircuitState(innerScene.items)
    const uInner = stInner.readings.get(voltmeter.id)!.voltage
    const iInner = stInner.readings.get(ammeter.id)!.current
    expect(u1 - uInner).toBeCloseTo(iInner * 0.5, 2)
  })
})
