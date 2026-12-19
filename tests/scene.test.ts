// SPDX-License-Identifier: GPL-3.0-only

import { describe, expect, it } from 'vitest'
import { makeItem } from '../src/scene/model'
import { MAX_BYTES, parseScene, serializeScene } from '../src/scene/scene'

const a = { x: -33, y: 2 }
const b = { x: 8, y: 50 }
const line = { start: a, end: b }
const arc = { vertex: b, centerOfCurvature: a, arcAngleDegrees: 110 }
const sourceId = 'ce53dcbc-1deb-42e7-81af-89c48928f02e'
const mirrorId = '40976648-8d87-462e-8dc1-cff3032a964a'
const lensId = '68c717bf-11b0-416a-b2b5-7879483de366'
const empty = '00000000-0000-0000-0000-000000000000'

function optical(fields: object, dataVersion = 14) {
  return JSON.stringify({ dataVersion, scene: { lightSources: [], mirrors: [], ...fields } })
}

describe('Legacy LightDraw optical files', () => {
  it('opens all historical versions with defaults and upgrades to v14', () => {
    for (let version = 1; version <= 14; version++) {
      const scene = parseScene(
        optical(
          {
            name: 'Old',
            lightSources: [{ position: a, directionDegrees: 7 }],
            mirrors: [{ ...line, id: empty }],
            lenses: [{ ...line, focalLength: 200, kind: 1 }],
          },
          version,
        ),
        'optical',
      )
      const [source, mirror, lens] = scene.items
      expect(source).toMatchObject({
        kind: 'pointSource',
        name: 'Point Source 1',
        composite: false,
        angle: 7,
        spread: 360,
        wavelength: 580,
      })
      expect(mirror.id).not.toBe(empty)
      expect(mirror.id).not.toBe(source.id)
      expect(lens).toMatchObject({ kind: 'concaveLens', focal: 200, dispersion: 'none', level: 5 })
      const saved = serializeScene(scene, 'optical')
      expect(JSON.parse(saved).dataVersion).toBe(14)
      expect(parseScene(saved, 'optical')).toEqual(scene)
    }
  })

  it('reads a UTF-8 BOM, case-insensitive keys and numeric enum values', () => {
    const input =
      '\uFEFF' +
      JSON.stringify({
        DataVersion: 14,
        SceneType: 'optical',
        Scene: {
          LightSources: [{ Kind: 1, Spectrum: 1, Position: { X: 0, Y: 0 }, End: { X: 0, Y: -2 } }],
          Mirrors: [],
          Groups: null,
        },
      })
    const [beam] = parseScene(input, 'optical').items
    expect(beam).toMatchObject({ kind: 'beam', composite: true, wavelength: 550 })
    expect(beam.angle).toBeCloseTo(0)
  })

  it('normalizes legacy wavelengths, signed focal lengths and dispersion levels', () => {
    const scene = parseScene(
      optical({
        lightSources: [
          { position: a, wavelengthNanometers: 0 },
          { position: b, wavelengthNanometers: 640, spectrum: 'composite' },
        ],
        lenses: [{ ...line, kind: 'concave', focalLength: -200, dispersionLevel: 44 }],
      }),
      'optical',
    )
    expect(scene.items[0].wavelength).toBe(580)
    expect(scene.items[1].wavelength).toBe(550)
    expect(scene.items[2]).toMatchObject({ kind: 'concaveLens', focal: 200, level: 10 })
  })

  it('round trips all optical tools, preserving names, geometry, hidden state and group IDs', () => {
    const scene = parseScene(
      optical({
        name: '反射与色散',
        lightSources: [
          {
            id: sourceId,
            position: a,
            name: '单色光',
            wavelengthNanometers: 496,
            spreadDegrees: 120,
          },
          {
            kind: 'parallelLine',
            position: b,
            end: a,
            directionDegrees: -3,
            spectrum: 'Composite',
          },
        ],
        mirrors: [{ ...line, id: mirrorId, isTemporarilyHidden: true }],
        concaveSphericalMirrors: [arc],
        convexSphericalMirrors: [arc],
        beamSplitters: [line],
        screens: [line],
        apertures: [{ ...line, openingSize: 11 }],
        reflectionGratings: [{ ...line, grooveDensityLinesPerMillimeter: 490 }],
        concaveGratings: [{ ...arc, grooveDensityLinesPerMillimeter: 520 }],
        lenses: [
          { ...line, id: lensId, kind: 'convex', dispersionMode: 'normal', focalLength: 100 },
          {
            ...line,
            kind: 'concave',
            dispersionMode: 'anomalous',
            focalLength: 250,
            dispersionLevel: 9,
          },
        ],
        groups: [{ name: '  组合  ', memberIds: [sourceId, mirrorId], primaryMemberId: mirrorId }],
      }),
      'optical',
    )
    expect(scene.items.map((item) => item.kind)).toEqual([
      'pointSource',
      'beam',
      'mirror',
      'concaveMirror',
      'convexMirror',
      'splitter',
      'screen',
      'aperture',
      'grating',
      'concaveGrating',
      'convexLens',
      'concaveLens',
    ])
    expect(scene.items[2]).toMatchObject({ hidden: true })
    expect(scene.items[9]).toMatchObject({ grooves: 520, a: b, b: a, arc: 110 })
    expect(scene.items[11]).toMatchObject({ level: 9, focal: 250, dispersion: 'anomalous' })
    expect(scene.groups[0]).toMatchObject({ name: '组合', primaryMemberId: mirrorId })
    const saved = serializeScene(scene, 'optical')
    const file = JSON.parse(saved)
    expect(file.sceneType).toBeUndefined()
    expect(file.scene.lightSources[0]).toMatchObject({ wavelengthNanometers: 496, name: '单色光' })
    expect(file.scene.lightSources[1]).toMatchObject({ kind: 'parallelLine', directionDegrees: -3 })
    expect(file.scene.concaveGratings[0]).toMatchObject(arc)
    expect(parseScene(saved, 'optical')).toEqual(scene)
  })

  it('repairs dangling groups, duplicate references and missing primary members', () => {
    const scene = parseScene(
      optical({
        lightSources: [{ position: a, id: sourceId }],
        mirrors: [{ ...line, id: mirrorId }],
        lenses: [{ ...line, id: lensId, focalLength: 300 }],
        groups: [
          { memberIds: [mirrorId, empty] },
          {
            memberIds: [sourceId.toUpperCase(), sourceId, mirrorId, empty],
            primaryMemberId: lensId,
          },
          { memberIds: [mirrorId, lensId] },
        ],
      }),
      'optical',
    )
    expect(scene.groups).toHaveLength(1)
    expect(scene.groups[0]).toMatchObject({
      name: 'Group 2',
      memberIds: [sourceId, mirrorId],
      primaryMemberId: sourceId,
    })
  })
})

describe('Electromagnetic scene files', () => {
  it('requires legacy primary arrays and checks field geometry and units', () => {
    const magnetic = (scene: object) =>
      parseScene(
        JSON.stringify({ dataVersion: 1, sceneType: 'magnetostatic', scene }),
        'electromagnetic',
      )
    expect(() => magnetic({})).toThrow(/conductors/)
    expect(() => magnetic({ conductors: [], planarLoops: [{ center: a, radius: 0 }] })).toThrow(
      /radius/,
    )
    expect(() => magnetic({ conductors: [{ ...line, currentAmperes: '2' }] })).toThrow(
      /currentAmperes/,
    )
    const [loop] = magnetic({ conductors: [], verticalLoops: [{ center: b }] }).items
    expect(loop).toMatchObject({ kind: 'verticalLoop', radius: 80, current: 1, angle: 0 })
  })

  it('imports legacy electrostatic and magnetostatic files and round trips combined scenes', () => {
    const electricFile = {
      dataVersion: 1,
      sceneType: 'electrostatic',
      scene: {
        name: '电场',
        charges: [{ name: '负电荷', position: a, chargeNanocoulombs: -2.5 }],
        plates: [{ name: '极板', ...line, potentialVolts: 120 }],
      },
    }
    const electricScene = parseScene(JSON.stringify(electricFile), 'electromagnetic')
    expect(electricScene.items[0]).toMatchObject({ kind: 'charge', a, charge: -2.5 })
    expect(electricScene.items[1]).toMatchObject({ kind: 'plate', a, b, potential: 120 })

    const magneticFile = {
      dataVersion: 1,
      sceneType: 'magnetostatic',
      scene: {
        name: '磁场',
        conductors: [{ name: '导线', ...line, currentAmperes: -3 }],
        verticalConductors: [{ name: '垂直导线', position: b, currentAmperes: 2 }],
        planarLoops: [{ name: '线圈', center: a, currentAmperes: 4, radius: 14 }],
        verticalLoops: [
          { name: '垂直线圈', center: b, currentAmperes: -1, radius: 30, angleDegrees: -22 },
        ],
      },
    }
    const magneticScene = parseScene(JSON.stringify(magneticFile), 'electromagnetic')
    expect(magneticScene.items.map((item) => item.kind)).toEqual([
      'wire',
      'verticalWire',
      'loop',
      'verticalLoop',
    ])
    expect(magneticScene.items[3]).toMatchObject({ angle: -22, radius: 30, current: -1, a: b })

    const combinedFile = {
      dataVersion: 1,
      sceneType: 'electromagnetic',
      scene: {
        name: '电磁场',
        charges: electricFile.scene.charges,
        plates: electricFile.scene.plates,
        conductors: magneticFile.scene.conductors,
        verticalConductors: magneticFile.scene.verticalConductors,
        planarLoops: magneticFile.scene.planarLoops,
        verticalLoops: magneticFile.scene.verticalLoops,
      },
    }
    const combined = parseScene(JSON.stringify(combinedFile), 'electromagnetic')
    expect(combined.items.map((item) => item.kind)).toEqual([
      'charge',
      'plate',
      'wire',
      'verticalWire',
      'loop',
      'verticalLoop',
    ])
    expect(JSON.parse(serializeScene(combined, 'electromagnetic'))).toEqual(combinedFile)
  })
})

describe('Scene validation', () => {
  it('requires a matching module and a supported integer version', () => {
    const electric = JSON.stringify({
      dataVersion: 1,
      sceneType: 'electrostatic',
      scene: { charges: [] },
    })
    const em = JSON.stringify({
      dataVersion: 1,
      sceneType: 'electromagnetic',
      scene: {},
    })
    expect(() => parseScene(electric, 'optical')).toThrow(/matching/)
    expect(() => parseScene(em, 'optical')).toThrow(/matching/)
    expect(() => parseScene(optical({}, 1), 'electromagnetic')).toThrow(/matching/)
    for (const version of [0, 1.5, 16]) {
      expect(() => parseScene(optical({}, version), 'optical')).toThrow(/version/)
    }
  })

  it('rejects malformed documents, invalid IDs, invalid numbers and degenerate geometry', () => {
    for (const input of [
      '{',
      'null',
      '{"dataVersion":14}',
      '{"dataVersion":14,"scene":{}}',
      optical({ lightSources: null }),
      optical({ lightSources: [null] }),
      optical({ lightSources: [{ position: a, kind: 'invalid' }] }),
      optical({ mirrors: [{ ...line, id: 'not-a-guid' }] }),
      optical({
        mirrors: [
          { ...line, id: mirrorId },
          { ...line, id: mirrorId.toUpperCase() },
        ],
      }),
      optical({ mirrors: [{ ...line, id: mirrorId }], groups: [{ id: mirrorId }] }),
      optical({ mirrors: [{ start: a, end: a }] }),
      optical({ mirrors: [{ start: a, end: { x: 1e10, y: 0 } }] }),
      optical({ apertures: [{ ...line, openingSize: -1 }] }),
      optical({ lenses: [{ ...line, focalLength: 0 }] }),
      optical({ reflectionGratings: [{ ...line, grooveDensityLinesPerMillimeter: 0 }] }),
    ])
      expect(() => parseScene(input, 'optical')).toThrow()
  })

  it('limits the number of items per array and the number of UTF-8 bytes per file', () => {
    const many = optical({ mirrors: Array(10_001).fill(line) })
    expect(() => parseScene(many, 'optical')).toThrow(/mirrors/)
    const wide = optical({ name: '光'.repeat(Math.floor(MAX_BYTES / 3)) })
    expect(wide.length).toBeLessThan(MAX_BYTES)
    expect(() => parseScene(wide, 'optical')).toThrow(/16 MiB/)
  })

  it('does not silently drop invalid or incompatible items on export', () => {
    const mirror = makeItem('mirror', a, b)
    const scene = { name: 'scene', items: [mirror], groups: [] }
    expect(() => serializeScene(scene, 'electromagnetic')).toThrow(/kind/)
    mirror.a = { x: Number.NaN, y: 0 }
    expect(() => serializeScene(scene, 'optical')).toThrow()
  })
})

describe('Version 15 optical files', () => {
  it('preserves glass geometry, dispersion, stops, gratings and splitter settings', () => {
    const scene = parseScene(
      optical(
        {
          beamSplitters: [{ ...line, transmission: 0.22 }],
          circleGlasses: [{ center: a, radius: 75, refractiveIndex: 1.33 }],
          prisms: [
            {
              center: b,
              radius: 110,
              angleDegrees: -90,
              dispersionMode: 'normal',
              dispersionLevel: 7,
            },
          ],
          glassSlabs: [{ ...line, thickness: 33, isTemporarilyHidden: true }],
          circleBlockers: [{ center: b, radius: 23 }],
          transmissionGratings: [{ ...line, grooveDensityLinesPerMillimeter: 430 }],
        },
        15,
      ),
      'optical',
    )
    expect(scene.items.map((i) => i.kind)).toEqual([
      'splitter',
      'circleGlass',
      'prism',
      'slab',
      'circleBlocker',
      'transmissionGrating',
    ])
    expect(scene.items[1].refractiveIndex).toBe(1.33)
    expect(scene.items[2]).toMatchObject({
      angle: -90,
      radius: 110,
      dispersion: 'normal',
      level: 7,
    })
    const text = serializeScene(scene, 'optical')
    expect(JSON.parse(text).dataVersion).toBe(15)
    expect(parseScene(text, 'optical')).toEqual(scene)
    const split = { ...scene, items: [scene.items[0]] }
    expect(JSON.parse(serializeScene(split, 'optical')).dataVersion).toBe(15)
    split.items[0].transmission = 0.5
    expect(JSON.parse(serializeScene(split, 'optical')).dataVersion).toBe(14)
  })
  it('rejects invalid material, geometry and power settings', () => {
    for (const fields of [
      { beamSplitters: [{ ...line, transmission: 1.01 }] },
      { circleGlasses: [{ center: a, radius: 10, refractiveIndex: 0.9 }] },
      { glassSlabs: [{ ...line, thickness: 0 }] },
      { prisms: [{ center: a, radius: -8 }] },
      { circleBlockers: [{ center: a }] },
      { transmissionGratings: [{ ...line, grooveDensityLinesPerMillimeter: 0 }] },
    ])
      expect(() => parseScene(optical(fields, 15), 'optical')).toThrow()
  })
})
