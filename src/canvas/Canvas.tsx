// SPDX-License-Identifier: GPL-3.0-only

import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
  type Ref,
} from 'react'
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Compass,
  Grid2X2,
  Maximize,
  Minus,
  Play,
  Plus,
  RotateCcw,
  Tags,
  Trash2,
  Scan,
  PanelLeftOpen,
  PanelRightOpen,
  Waves,
  X,
} from 'lucide-react'
import { displayName, names, nextName, type T } from '../i18n/catalog'
import { Button } from '../components/Controls'
import { CircuitScope } from '../components/CircuitScope'
import {
  findNearestPin,
  findNearestWirePoint,
  moveCircuitSelection,
  toggleSwitchItem,
  wiperFromWorld,
} from './circuitInteraction'
import { rheostatWiperWorld, type CircuitVisual } from './circuitRender'
import { bounds, fit, hit, primary, projection, selectionFor, zoomAt } from './geometry'
import { commit, type Workspace } from '../scene/history'
import {
  removeItems,
  angle,
  canRotate,
  distance,
  handle,
  isArc,
  isCircuitComponent,
  isCircuitWire,
  hasRadius,
  isDisk,
  isMass,
  isPoint,
  kindOf,
  makeItem,
  point,
  rad,
  snapCircuit,
  sub,
  toolItem,
  transform,
  type Item,
  type Tool,
  type Mode,
  type Point,
  type Scene,
} from '../scene/model'
import {
  draw,
  drawSimulation,
  drawElements,
  gridInterval,
  type Display,
  type GravityVisual,
} from './render'
import { useSimulation } from '../simulation/useSimulation'
import {
  circuitTimeScale,
  createCircuitState,
  formatTime,
  orthogonalRoute,
  simplifyPolyline,
  stepCircuitSimulation,
  type CircuitSimulationState,
  type ComponentReading,
  type JunctionNode,
  type WireReading,
} from '../simulation/circuit'
import {
  advanceSimulation,
  applyBodiesToItems,
  bodiesFromItems,
  computeTelemetry,
  createSimulationState,
  GRAVITY_WARN_FACTOR,
  gravityCullBounds,
  predictTrajectories,
  removeBodiesById,
  velocityFromTip,
  velocityHandlePoint,
  velocityTip,
  type GravitySimulationState,
} from '../simulation/gravity'

export type GravityCanvasProps = {
  playing: boolean
  restitution: number
  resetToken: number
  stepToken: number
  defaults: { mass: number; radius: number }
  onPause: () => void
  onResume: () => void
  onReset: () => void
  onSyncLive: (items: Item[] | null, elapsed: number) => void
  onNotify?: (message: string) => void
}

export type CircuitCanvasProps = {
  playing: boolean
  resetToken: number
  stepToken: number
  placeAngle: number
  selectedJunctionKey: string | null
  onSelectJunction: (key: string | null) => void
  onSyncReadings: (
    readings: Map<string, ComponentReading>,
    wireReadings: Map<string, WireReading>,
    junctionNodes: JunctionNode[],
    hasAc: boolean,
    elapsed: number,
  ) => void
}

type Props = {
  mode: Mode
  doc: Workspace
  change: (patch: Partial<Workspace>) => void
  display: Display
  toggle: (prop: keyof Display) => void
  t: T
  canvasRef: Ref<{ png: () => Promise<Blob> }>
  showLeft: boolean
  showRight: boolean
  openPanel: (left: boolean) => void
  cancel: number
  gravity?: GravityCanvasProps
  circuit?: CircuitCanvasProps
}
type Drag = {
  action: 'pan' | 'move' | 'rotate' | 'box' | 'velocity' | 'placeVelocity' | 'wiper'
  start: Point
  pixel: Point
  ids: string[]
  pivot: Point
  center: Point
  pointer: number
  dragged?: boolean
}

function toolHint(tool: Tool, started: boolean, t: T, wiring = false) {
  if (wiring) {
    return t(
      '点击目标引脚或已有导线完成连线，点击空白处添加折点，按 Tab 切换折线方向，右键取消',
      'Click a pin or wire to finish, click empty space for a corner, Tab to flip bend, right-click to cancel',
    )
  }
  if (tool === 'select') return ''
  if (tool === 'delete') return t('点击要删除的元件', 'Click an element to erase')
  if (tool === 'pan') return t('拖动画布以平移', 'Drag to pan')
  const kind = kindOf(tool)
  if (isCircuitWire(kind)) {
    return t('点击元件引脚或网格点开始连线', 'Click any pin or grid point to start wiring')
  }
  if (isCircuitComponent(kind)) {
    return t(
      '点击画布放置元件（按 R 顺时针旋转 90°）',
      'Click canvas to place component (R to rotate 90°)',
    )
  }
  if (isMass(kind)) {
    return started
      ? t(
          '拖动或移动鼠标设定初速度方向与大小，点击或松开确认新增（中心为静止 v=0）',
          'Drag or move to set initial velocity, click or release to confirm (center = v=0)',
        )
      : t(
          '点击画布放置质点位置，再设定初始速度方向与大小',
          'Click to place the mass position, then set initial velocity',
        )
  }
  if (isPoint(kind)) return t('点击画布放置', 'Click to place')
  if (!started) {
    if (hasRadius(kind)) return t('点击确定中心', 'Set the center')
    if (kind === 'slab') return t('点击确定中线起点', 'Set the start of the centerline')
    return t('点击确定起点', 'Click a starting point')
  }
  if (isArc(kind)) return t('点击确定曲率中心', 'Set the center of curvature')
  if (kind === 'prism') return t('点击确定一个顶点', 'Set a vertex')
  if (isDisk(kind)) return t('点击确定半径', 'Set the radius')
  if (kind === 'slab') return t('点击确定中线终点', 'Set the end of the centerline')
  return t('点击确定第二点', 'Click a second point')
}

export function Canvas({
  doc,
  mode,
  change,
  display,
  toggle,
  t,
  canvasRef,
  showLeft,
  showRight,
  openPanel,
  cancel,
  gravity,
  circuit,
}: Props) {
  const { view, scene, tool, selection, density } = doc
  const canvas = useRef<HTMLCanvasElement>(null)
  const base = useRef<HTMLCanvasElement>(null)
  const simRef = useRef<GravitySimulationState | null>(null)
  const circuitSimRef = useRef<CircuitSimulationState | null>(null)
  const [simTick, setSimTick] = useState(0)
  const [circuitTick, setCircuitTick] = useState(0)
  const [boundaryWarning, setBoundaryWarning] = useState<string[]>([])
  const [showField, setShowField] = useState(true)
  const [showVectors, setShowVectors] = useState(true)
  const [showFlow, setShowFlow] = useState(true)
  const [showScope, setShowScope] = useState(false)
  const [wireAnchor, setWireAnchor] = useState<Point[] | null>(null)
  const [wireFlip, setWireFlip] = useState(false)
  const [size, setSize] = useState({ width: 900, height: 610 })
  const [cursor, setCursor] = useState<Point>()
  const [start, setStart] = useState<Point>()
  const [draft, setDraft] = useState<Scene>()
  const [drag, setDrag] = useState<Drag>()
  const [ratio, setRatio] = useState(1)
  const proj = projection(size, view, mode)
  const placing = tool !== 'select' && tool !== 'pan' && tool !== 'delete'
  const isGravity = mode === 'gravitational'
  const isCircuit = mode === 'circuit'
  const playing = isGravity && !!gravity?.playing
  const circuitPlaying = isCircuit && !!circuit?.playing
  const restitution = gravity?.restitution ?? 1
  const massDefaults = gravity?.defaults ?? { mass: 20, radius: 18 }

  const liveScene: Scene =
    isGravity && simRef.current
      ? { ...scene, items: applyBodiesToItems(scene.items, simRef.current.bodies) }
      : scene
  const active = draft ?? liveScene
  const { result, pending } = useSimulation(mode, active.items, density)

  const massPreview: Item | undefined =
    isGravity && tool === 'mass' && start
      ? (() => {
          const target = cursor ?? start
          const snappedZero = distance(target, start) * proj.unit < 8
          const vel = snappedZero ? point(0, 0) : velocityFromTip(start, target)
          return {
            ...makeItem('mass', start, start),
            id: '__preview__',
            radius: massDefaults.radius,
            mass: massDefaults.mass,
            vx: vel.x,
            vy: vel.y,
          }
        })()
      : undefined

  const velocityDragItem =
    isGravity && drag?.action === 'velocity'
      ? active.items.find((i) => i.id === drag.ids[0])
      : undefined
  const badgeSource = massPreview ?? velocityDragItem
  const velocityBadge = badgeSource
    ? (() => {
        const speed = Math.hypot(badgeSource.vx, badgeSource.vy)
        const angleDeg = speed > 1e-6 ? Math.atan2(badgeSource.vy, badgeSource.vx) / rad : 0
        const tip = speed > 1e-6 ? velocityTip(badgeSource) : badgeSource.a
        return { tip, speed, angleDeg }
      })()
    : undefined

  const committedBodies = isGravity
    ? simRef.current && !draft
      ? simRef.current.bodies
      : bodiesFromItems(active.items)
    : []
  const gravityBodies = isGravity
    ? massPreview
      ? bodiesFromItems([...active.items, massPreview])
      : committedBodies
    : []

  const cullBounds = isGravity
    ? gravityCullBounds(view.center, size.width, size.height, proj.unit)
    : undefined

  const gravityVisual: GravityVisual | undefined = isGravity
    ? {
        bodies: gravityBodies,
        trails: simRef.current && !draft && !massPreview ? simRef.current.trails : undefined,
        predictions: !playing
          ? predictTrajectories(
              massPreview ? [...active.items, massPreview] : active.items,
              restitution,
              cullBounds,
            )
          : undefined,
        showField,
        showVectors,
        playing,
        velocityBadge,
      }
    : undefined

  const telemetry = isGravity
    ? computeTelemetry(
        committedBodies,
        simRef.current ? simRef.current.time : 0,
        simRef.current ? simRef.current.collisions : 0,
      )
    : undefined

  const hoverPin =
    isCircuit && cursor && !drag && (tool === 'select' || tool === 'circuitWire' || !!wireAnchor)
      ? findNearestPin(active, cursor, proj.unit)
      : undefined

  const wireDraft =
    isCircuit && wireAnchor && wireAnchor.length > 0 && cursor
      ? (() => {
          const pinHit = findNearestPin(active, cursor, proj.unit)
          const wireHit = !pinHit ? findNearestWirePoint(active, cursor, proj.unit) : undefined
          const target = pinHit ? pinHit.pin.world : wireHit ? wireHit.point : snapCircuit(cursor)
          const last = wireAnchor[wireAnchor.length - 1]
          const previewPts = simplifyPolyline([
            ...wireAnchor,
            ...orthogonalRoute(last, target, wireFlip),
            target,
          ])
          return { points: previewPts, targetPin: pinHit?.pin }
        })()
      : undefined

  const componentGhost: Item | undefined =
    isCircuit && placing && isCircuitComponent(kindOf(tool)) && cursor && !wireAnchor
      ? {
          ...toolItem(tool, snapCircuit(cursor)),
          angle: circuit?.placeAngle ?? 0,
        }
      : undefined

  if (isCircuit && !circuitSimRef.current) {
    circuitSimRef.current = createCircuitState(active.items)
  }
  const circuitSim = isCircuit ? circuitSimRef.current : null

  const findNearestJunction = (p: Point) => {
    if (!circuitSim) return undefined
    const maxDist = Math.max(8, 13 / Math.max(0.2, proj.unit))
    let best: JunctionNode | undefined
    let bestD = maxDist
    for (const jn of circuitSim.junctionNodes) {
      const d = distance(jn.pos, p)
      if (d < bestD) {
        bestD = d
        best = jn
      }
    }
    return best
  }

  const hoverJunction =
    isCircuit && cursor && !drag && tool === 'select' && !wireAnchor
      ? findNearestJunction(cursor)
      : undefined

  const circuitVisual: CircuitVisual | undefined =
    isCircuit && circuitSim
      ? {
          readings: circuitSim.readings,
          wireReadings: circuitSim.wireReadings,
          junctions: circuitSim.junctions,
          junctionNodes: circuitSim.junctionNodes,
          wireCrossings: circuitSim.wireCrossings,
          flowOffset: circuitSim.flowOffset,
          showFlow,
          hasAc: circuitSim.telemetry.hasAc,
          hoverPin: hoverJunction ? undefined : hoverPin,
          hoverJunctionKey: hoverJunction?.key,
          selectedJunctionKey: circuit?.selectedJunctionKey ?? undefined,
          wireDraft,
          componentGhost,
        }
      : undefined

  const frame = {
    mode,
    t,
    scene: active,
    view: proj,
    selection,
    data: result?.data,
    gravity: gravityVisual,
    circuit: circuitVisual,
    ...display,
  }
  const hint = toolHint(tool, !!start, t, !!wireAnchor)

  useLayoutEffect(() => {
    const el = canvas.current!
    const resize = () => {
      setSize({ width: Math.max(1, el.clientWidth), height: Math.max(1, el.clientHeight) })
      setRatio(Math.min(3, devicePixelRatio || 1))
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    setStart(undefined)
    setDraft(undefined)
    setDrag(undefined)
    setWireAnchor(null)
  }, [scene, tool, cancel])

  useEffect(() => {
    if (!isCircuit) return
    circuitSimRef.current = createCircuitState(scene.items)
    const sim = circuitSimRef.current
    circuit?.onSyncReadings(
      new Map(sim.readings),
      new Map(sim.wireReadings),
      sim.junctionNodes,
      sim.telemetry.hasAc,
      sim.time,
    )
    setCircuitTick((n) => n + 1)
  }, [isCircuit, circuit?.resetToken])

  useEffect(() => {
    if (!isCircuit) return
    if (!circuitSimRef.current) circuitSimRef.current = createCircuitState(scene.items)
    else stepCircuitSimulation(circuitSimRef.current, scene.items, 1e-4, false)
    const sim = circuitSimRef.current
    circuit?.onSyncReadings(
      new Map(sim.readings),
      new Map(sim.wireReadings),
      sim.junctionNodes,
      sim.telemetry.hasAc,
      sim.time,
    )
    setCircuitTick((n) => n + 1)
  }, [isCircuit, scene])

  useEffect(() => {
    if (!isCircuit || !circuit?.stepToken) return
    if (!circuitSimRef.current) circuitSimRef.current = createCircuitState(scene.items)
    const sim = circuitSimRef.current
    const dt = 0.02 * circuitTimeScale(density)
    stepCircuitSimulation(sim, scene.items, dt, true)
    sim.flowOffset += 0.02
    circuit.onSyncReadings(
      new Map(sim.readings),
      new Map(sim.wireReadings),
      sim.junctionNodes,
      sim.telemetry.hasAc,
      sim.time,
    )
    setCircuitTick((n) => n + 1)
  }, [isCircuit, circuit?.stepToken])

  useEffect(() => {
    if (!isGravity) return
    simRef.current = null
    setBoundaryWarning([])
    setSimTick((n) => n + 1)
    gravity?.onSyncLive(null, 0)
  }, [scene, gravity?.resetToken])

  function handleRemovedBodies(
    removedIds: string[],
    sourceItems: Item[],
    currentSelection: string[],
  ) {
    if (!removedIds.length) return
    const removedSet = new Set(removedIds)
    if (currentSelection.some((id) => removedSet.has(id))) {
      change({ selection: currentSelection.filter((id) => !removedSet.has(id)) })
    }
    const labels = removedIds
      .map((id) => {
        const found = sourceItems.find((i) => i.id === id)
        return found ? displayName(found, t) : t('质点', 'body')
      })
      .join('、')
    gravity?.onNotify?.(
      t(
        `质点「${labels}」已超出画布 500% 范围并消失`,
        `Removed beyond 500% canvas bounds: ${labels}`,
      ),
    )
  }

  useEffect(() => {
    if (!isGravity || !gravity?.stepToken) return
    if (!simRef.current) simRef.current = createSimulationState(scene.items)
    const cull = gravityCullBounds(view.center, size.width, size.height, proj.unit)
    const warn = gravityCullBounds(
      view.center,
      size.width,
      size.height,
      proj.unit,
      GRAVITY_WARN_FACTOR,
    )
    const { removed, warned } = advanceSimulation(
      simRef.current,
      0.04 * (density / 100),
      restitution,
      cull,
      warn,
    )
    handleRemovedBodies(removed, scene.items, selection)
    if (warned.length > 0) setBoundaryWarning(warned)
    setSimTick((n) => n + 1)
    gravity.onSyncLive(applyBodiesToItems(scene.items, simRef.current.bodies), simRef.current.time)
  }, [gravity?.stepToken])

  const liveRenderRef = useRef({
    scene,
    view,
    size,
    ratio,
    selection,
    display,
    t,
    density,
    restitution,
    showField,
    showVectors,
    onSyncLive: gravity?.onSyncLive,
    onPause: gravity?.onPause,
    handleRemovedBodies,
  })
  liveRenderRef.current = {
    scene,
    view,
    size,
    ratio,
    selection,
    display,
    t,
    density,
    restitution,
    showField,
    showVectors,
    onSyncLive: gravity?.onSyncLive,
    onPause: gravity?.onPause,
    handleRemovedBodies,
  }

  useEffect(() => {
    if (!playing) {
      if (isGravity && simRef.current) {
        gravity?.onSyncLive(
          applyBodiesToItems(scene.items, simRef.current.bodies),
          simRef.current.time,
        )
        setSimTick((n) => n + 1)
      }
      return
    }
    setBoundaryWarning([])
    if (!simRef.current) simRef.current = createSimulationState(liveRenderRef.current.scene.items)
    let raf = 0
    let lastTime = performance.now()
    let lastSync = lastTime

    function tick(now: number) {
      const cfg = liveRenderRef.current
      const rawDt = Math.min(0.04, Math.max(0.001, (now - lastTime) / 1000))
      lastTime = now
      const sim = simRef.current
      if (!sim) return
      const nextProj = projection(cfg.size, cfg.view, 'gravitational')
      const cull = gravityCullBounds(
        cfg.view.center,
        cfg.size.width,
        cfg.size.height,
        nextProj.unit,
      )
      const warn = gravityCullBounds(
        cfg.view.center,
        cfg.size.width,
        cfg.size.height,
        nextProj.unit,
        GRAVITY_WARN_FACTOR,
      )
      const { removed, warned } = advanceSimulation(
        sim,
        rawDt * (cfg.density / 100),
        cfg.restitution,
        cull,
        warn,
      )

      const nextScene: Scene = {
        ...cfg.scene,
        items: applyBodiesToItems(cfg.scene.items, sim.bodies),
      }
      const nextSelection = removed.length
        ? cfg.selection.filter((id) => !removed.includes(id))
        : cfg.selection
      const nextFrame = {
        mode: 'gravitational' as const,
        t: cfg.t,
        scene: nextScene,
        view: nextProj,
        selection: nextSelection,
        ...cfg.display,
        gravity: {
          bodies: sim.bodies,
          trails: sim.trails,
          showField: cfg.showField,
          showVectors: cfg.showVectors,
          playing: warned.length === 0,
        },
      }
      drawSimulation(context(base.current!, cfg.size, cfg.ratio), nextFrame)
      drawElements(context(canvas.current!, cfg.size, cfg.ratio), nextFrame)

      if (removed.length > 0) {
        cfg.handleRemovedBodies(removed, cfg.scene.items, cfg.selection)
        lastSync = now
        setSimTick((n) => n + 1)
        cfg.onSyncLive?.(nextScene.items, sim.time)
      }
      if (warned.length > 0) {
        setBoundaryWarning(warned)
        setSimTick((n) => n + 1)
        cfg.onSyncLive?.(nextScene.items, sim.time)
        cfg.onPause?.()
        return
      }
      if (removed.length === 0 && now - lastSync >= 90) {
        lastSync = now
        setSimTick((n) => n + 1)
        cfg.onSyncLive?.(nextScene.items, sim.time)
      }
      raf = requestAnimationFrame(tick)
    }

    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing])

  const circuitLiveRef = useRef({
    active,
    view,
    size,
    ratio,
    selection,
    display,
    t,
    density,
    showFlow,
    hoverPin: hoverJunction ? undefined : hoverPin,
    hoverJunctionKey: hoverJunction?.key,
    selectedJunctionKey: circuit?.selectedJunctionKey ?? undefined,
    wireDraft,
    componentGhost,
    onSyncReadings: circuit?.onSyncReadings,
  })
  circuitLiveRef.current = {
    active,
    view,
    size,
    ratio,
    selection,
    display,
    t,
    density,
    showFlow,
    hoverPin: hoverJunction ? undefined : hoverPin,
    hoverJunctionKey: hoverJunction?.key,
    selectedJunctionKey: circuit?.selectedJunctionKey ?? undefined,
    wireDraft,
    componentGhost,
    onSyncReadings: circuit?.onSyncReadings,
  }

  useEffect(() => {
    if (!circuitPlaying) return
    let raf = 0
    let lastTime = performance.now()
    let lastSync = lastTime

    function tick(now: number) {
      const cfg = circuitLiveRef.current
      const rawDt = Math.min(0.04, Math.max(0.001, (now - lastTime) / 1000))
      lastTime = now
      if (!circuitSimRef.current) {
        circuitSimRef.current = createCircuitState(cfg.active.items)
      }
      const sim = circuitSimRef.current
      const simDt = rawDt * circuitTimeScale(cfg.density)
      stepCircuitSimulation(sim, cfg.active.items, simDt, true)
      sim.flowOffset += rawDt

      const nextProj = projection(cfg.size, cfg.view, 'circuit')
      drawElements(context(canvas.current!, cfg.size, cfg.ratio), {
        mode: 'circuit',
        t: cfg.t,
        scene: cfg.active,
        view: nextProj,
        selection: cfg.selection,
        ...cfg.display,
        circuit: {
          readings: sim.readings,
          wireReadings: sim.wireReadings,
          junctions: sim.junctions,
          junctionNodes: sim.junctionNodes,
          wireCrossings: sim.wireCrossings,
          flowOffset: sim.flowOffset,
          showFlow: cfg.showFlow,
          hasAc: sim.telemetry.hasAc,
          hoverPin: cfg.hoverPin,
          hoverJunctionKey: cfg.hoverJunctionKey,
          selectedJunctionKey: cfg.selectedJunctionKey,
          wireDraft: cfg.wireDraft,
          componentGhost: cfg.componentGhost,
        },
      })

      if (now - lastSync >= 80) {
        lastSync = now
        setCircuitTick((n) => n + 1)
        cfg.onSyncReadings?.(
          new Map(sim.readings),
          new Map(sim.wireReadings),
          sim.junctionNodes,
          sim.telemetry.hasAc,
          sim.time,
        )
      }
      raf = requestAnimationFrame(tick)
    }

    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [circuitPlaying])

  useEffect(() => {
    const el = canvas.current!
    function wheel(e: WheelEvent) {
      e.preventDefault()
      if (drag) return
      const rect = el.getBoundingClientRect()
      const p = point(e.clientX - rect.left, e.clientY - rect.top)
      const amount = e.deltaY * (e.deltaMode === 1 ? 15 : 1)
      change({ view: zoomAt(size, view, mode, p, Math.exp(-amount * 0.0018)) })
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [view, size, mode, change, drag])

  function context(
    el: HTMLCanvasElement,
    targetSize: { width: number; height: number } = size,
    targetRatio = ratio,
  ) {
    const w = Math.round(targetSize.width * targetRatio),
      h = Math.round(targetSize.height * targetRatio)
    if (el.width !== w || el.height !== h) {
      el.width = w
      el.height = h
    }
    const c = el.getContext('2d')!
    c.setTransform(targetRatio, 0, 0, targetRatio, 0, 0)
    return c
  }
  // Handles and previews can change while a long integration is still in
  // progress. Keep the simulation layer intact until its replacement arrives.
  useLayoutEffect(() => {
    drawSimulation(context(base.current!), frame)
  }, [
    result,
    ratio,
    size,
    view,
    display.dark,
    display.grid,
    isGravity ? active : null,
    isGravity ? showField : null,
    isGravity ? playing : null,
    isGravity ? restitution : null,
    isGravity ? simTick : null,
    isGravity && start ? cursor : null,
  ])

  useLayoutEffect(() => {
    const preview =
      isGravity && tool === 'mass'
        ? massPreview
        : placing && start && cursor && distance(start, cursor) > 0
          ? toolItem(tool, start, cursor)
          : undefined
    drawElements(context(canvas.current!), {
      ...frame,
      preview: {
        item: preview,
        start,
        ghost:
          isGravity && tool === 'mass' && !start && cursor
            ? { pos: cursor, radius: massDefaults.radius, mass: massDefaults.mass }
            : undefined,
        box: drag?.action === 'box' && cursor ? [drag.start, cursor] : undefined,
      },
    })
  }, [
    active,
    ratio,
    size,
    view,
    selection,
    display,
    t,
    start,
    tool,
    showVectors,
    showFlow,
    playing,
    circuitPlaying,
    simTick,
    circuitTick,
    massDefaults,
    wireAnchor,
    wireFlip,
    circuit?.placeAngle,
    circuit?.selectedJunctionKey,
    start || drag?.action === 'box' || (isGravity && tool === 'mass') || isCircuit ? cursor : null,
  ])

  useImperativeHandle(canvasRef, () => ({
    async png() {
      if (pending || !result || result.error)
        throw new Error(
          t('请等模拟完成后再导出', 'Wait for the simulation to finish before exporting'),
        )
      const image = document.createElement('canvas')
      image.width = size.width * 2
      image.height = size.height * 2
      const c = image.getContext('2d')!
      c.scale(2, 2)
      draw(c, { ...frame, selection: [] })
      return new Promise<Blob>((resolve, reject) =>
        image.toBlob(
          (b) => (b ? resolve(b) : reject(new Error(t('导出失败', 'Export failed')))),
          'image/png',
        ),
      )
    },
  }))

  function local(e: PointerEvent<HTMLCanvasElement>) {
    const r = e.currentTarget.getBoundingClientRect()
    return point(e.clientX - r.left, e.clientY - r.top)
  }
  function commitMass(center: Point, tip: Point) {
    const snappedZero = distance(tip, center) * proj.unit < 8
    const vel = snappedZero ? point(0, 0) : velocityFromTip(center, tip)
    const item: Item = {
      ...makeItem('mass', center, center),
      radius: massDefaults.radius,
      mass: massDefaults.mass,
      vx: vel.x,
      vy: vel.y,
    }
    const baseScene = liveScene
    item.name = nextName(
      t(...names.mass),
      baseScene.items.map((i) => ({ name: displayName(i, t) })),
    )
    if (playing) gravity?.onPause()
    simRef.current = null
    gravity?.onSyncLive(null, 0)
    setStart(undefined)
    setDrag(undefined)
    change({
      ...commit(doc, { ...baseScene, items: [...baseScene.items, item] }, [item.id]),
      tool: 'select',
    })
  }

  function commitCircuitWire(points: Point[]) {
    const clean = simplifyPolyline(points)
    if (clean.length < 2 || distance(clean[0], clean[clean.length - 1]) < 1) {
      setWireAnchor(null)
      return
    }
    const item = makeItem('circuitWire', clean[0], clean[clean.length - 1])
    item.circuit = { wirePoints: clean.slice(1, -1) }
    item.name = nextName(
      t(...names.circuitWire),
      scene.items.map((i) => ({ name: displayName(i, t) })),
    )
    setWireAnchor(null)
    change(commit(doc, { ...scene, items: [...scene.items, item] }, [item.id]))
  }

  function down(e: PointerEvent<HTMLCanvasElement>) {
    if (!e.isPrimary || drag) return
    const el = e.currentTarget
    el.focus()
    const pixel = local(e),
      p = proj.world(pixel)
    setCursor(p)
    function begin(action: Drag['action'], ids: string[] = [], pivot = p) {
      el.setPointerCapture(e.pointerId)
      setDrag({ action, start: p, pixel, ids, pivot, center: view.center, pointer: e.pointerId })
    }
    if (e.button === 2 && (start || wireAnchor)) {
      setStart(undefined)
      setDrag(undefined)
      setWireAnchor(null)
      return
    }
    if (e.button !== 0 || tool === 'pan') {
      begin('pan')
      return
    }

    // Circuit-specific Multisim wiring & placement interactions
    if (isCircuit) {
      if (wireAnchor) {
        const pinHit = findNearestPin(liveScene, p, proj.unit)
        const wireHit = !pinHit ? findNearestWirePoint(liveScene, p, proj.unit) : undefined
        const target = pinHit ? pinHit.pin.world : wireHit ? wireHit.point : snapCircuit(p)
        const last = wireAnchor[wireAnchor.length - 1]
        const nextPts = simplifyPolyline([
          ...wireAnchor,
          ...orthogonalRoute(last, target, wireFlip),
          target,
        ])
        if (pinHit || wireHit) {
          commitCircuitWire(nextPts)
        } else {
          setWireAnchor(nextPts)
        }
        return
      }
      if (tool === 'circuitWire') {
        const pinHit = findNearestPin(liveScene, p, proj.unit)
        const wireHit = !pinHit ? findNearestWirePoint(liveScene, p, proj.unit) : undefined
        const anchorPt = pinHit ? pinHit.pin.world : wireHit ? wireHit.point : snapCircuit(p)
        setWireAnchor([anchorPt])
        return
      }
      if (placing && isCircuitComponent(kindOf(tool))) {
        const snapped = snapCircuit(p)
        const item = toolItem(tool, snapped, snapped)
        item.angle = circuit?.placeAngle ?? 0
        item.name = nextName(
          t(...names[tool]),
          scene.items.map((i) => ({ name: displayName(i, t) })),
        )
        change({
          ...commit(doc, { ...scene, items: [...scene.items, item] }, [item.id]),
          tool: 'select',
        })
        return
      }
      if (tool === 'select') {
        // Check rheostat wiper knob hit first so users can drag wipers live!
        for (const it of [...liveScene.items].reverse()) {
          if (it.kind === 'rheostat' && distance(rheostatWiperWorld(it), p) * proj.unit < 14) {
            circuit?.onSelectJunction(null)
            change({ selection: [it.id] })
            begin('wiper', [it.id], it.a)
            return
          }
        }
        // Clicking a solid wire junction dot opens its KCL inflow/outflow view!
        const junctionHit = findNearestJunction(p)
        if (junctionHit) {
          circuit?.onSelectJunction(junctionHit.key)
          change({ selection: [] })
          return
        }
        // Multisim behavior: clicking any terminal pin immediately starts a wire!
        const pinHit = findNearestPin(liveScene, p, proj.unit)
        if (pinHit) {
          circuit?.onSelectJunction(null)
          setWireAnchor([pinHit.pin.world])
          return
        }
      }
      circuit?.onSelectJunction(null)
    }
    if (placing) {
      if (isGravity && tool === 'mass') {
        if (playing) gravity?.onPause()
        if (!start) {
          setStart(p)
          begin('placeVelocity', [], p)
          return
        }
        commitMass(start, p)
        return
      }
      const item = toolItem(tool, start ?? p, p)
      if (!isPoint(item.kind)) {
        if (!start) {
          setStart(p)
          return
        }
        if (distance(p, start) * proj.unit < 4) return
      }
      item.name = nextName(
        t(...names[tool]),
        scene.items.map((i) => ({ name: displayName(i, t) })),
      )
      change({
        ...commit(doc, { ...scene, items: [...scene.items, item] }, [item.id]),
        tool: 'select',
      })
      return
    }
    const { item, pivot } = primary(liveScene, selection)
    if (
      isGravity &&
      tool === 'select' &&
      selection.length === 1 &&
      item &&
      isMass(item.kind) &&
      !playing &&
      distance(velocityHandlePoint(item, proj.unit), p) * proj.unit < 14
    ) {
      begin('velocity', [item.id], item.a)
      return
    }
    if (
      !isCircuit &&
      tool === 'select' &&
      item &&
      canRotate(item.kind) &&
      distance(handle(item), p) * proj.unit < 12
    ) {
      begin('rotate', selection, pivot)
      return
    }
    const target = hit(liveScene, p, proj.unit)
    if (tool === 'delete') {
      if (target) {
        if (playing) gravity?.onPause()
        simRef.current = null
        gravity?.onSyncLive(null, 0)
        change({ ...commit(doc, removeItems(liveScene, [target.id]), []), tool: 'select' })
      }
      return
    }
    if (!target) {
      if (e.shiftKey) begin('box', selection)
      else {
        change({ selection: [] })
        begin('pan')
      }
      return
    }
    const ids = selectionFor(liveScene, target.id)
    const included = selection.includes(target.id)
    if (e.shiftKey) {
      change({
        selection: included ? selection.filter((s) => !ids.includes(s)) : [...ids, ...selection],
      })
      return
    }
    const selected = included ? [target.id, ...selection.filter((s) => s !== target.id)] : ids
    change({ selection: selected })
    if (isGravity && playing) gravity?.onPause()
    begin('move', selected)
  }
  function move(e: PointerEvent<HTMLCanvasElement>) {
    if (!e.isPrimary) return
    const pixel = local(e),
      p = proj.world(pixel)
    setCursor(p)
    if (!drag || drag.pointer !== e.pointerId) return
    if (drag.action === 'placeVelocity') {
      if (!drag.dragged && distance(pixel, drag.pixel) >= 8) {
        setDrag({ ...drag, dragged: true })
      }
      return
    }
    if (drag.action === 'pan') {
      const shift = sub(pixel, drag.pixel)
      change({
        view: {
          ...view,
          center: sub(drag.center, point(shift.x / proj.unit, (shift.y * proj.sign) / proj.unit)),
        },
      })
    } else if (
      drag.action === 'move' ||
      drag.action === 'rotate' ||
      drag.action === 'velocity' ||
      drag.action === 'wiper'
    ) {
      setDraft(moved(drag, p))
    }
  }
  function moved(d: Drag, p: Point) {
    if (d.action === 'wiper') {
      const target = liveScene.items.find((i) => i.id === d.ids[0])
      if (!target) return liveScene
      const wiper = wiperFromWorld(target, p)
      return {
        ...liveScene,
        items: liveScene.items.map((i) =>
          i.id === d.ids[0] ? { ...i, circuit: { ...i.circuit, wiper } } : i,
        ),
      }
    }
    if (d.action === 'velocity') {
      const snappedZero = distance(p, d.pivot) * proj.unit < 8
      const vel = snappedZero ? point(0, 0) : velocityFromTip(d.pivot, p)
      return {
        ...liveScene,
        items: liveScene.items.map((i) => (i.id === d.ids[0] ? { ...i, vx: vel.x, vy: vel.y } : i)),
      }
    }
    if (distance(d.start, p) * proj.unit < 1) return liveScene
    if (d.action === 'move') {
      return isCircuit
        ? moveCircuitSelection(liveScene, d.ids, sub(p, d.start))
        : transform(liveScene, d.ids, d.pivot, sub(p, d.start))
    }
    const degrees = angle(d.pivot, p) - angle(d.pivot, d.start)
    return transform(liveScene, d.ids, d.pivot, point(0, 0), degrees)
  }
  function up(e: PointerEvent<HTMLCanvasElement>) {
    if (!drag || drag.pointer !== e.pointerId) return
    const p = proj.world(local(e))
    if (drag.action === 'placeVelocity') {
      if (drag.dragged && start) {
        commitMass(start, p)
      } else {
        setDrag(undefined)
      }
      return
    }
    if (
      drag.action === 'move' ||
      drag.action === 'rotate' ||
      drag.action === 'velocity' ||
      drag.action === 'wiper'
    ) {
      const next = moved(drag, p)
      if (next !== liveScene) {
        if (isGravity) {
          simRef.current = null
          gravity?.onSyncLive(null, 0)
        }
        change(commit(doc, next))
      }
    }
    if (drag.action === 'box') {
      const a = drag.start
      const ids = new Set(drag.ids)
      for (const i of liveScene.items) {
        const b = bounds(i)
        if (
          b.left >= Math.min(p.x, a.x) &&
          b.right <= Math.max(p.x, a.x) &&
          b.top >= Math.min(p.y, a.y) &&
          b.bottom <= Math.max(p.y, a.y)
        ) {
          for (const id of selectionFor(liveScene, i.id)) ids.add(id)
        }
      }
      change({ selection: [...ids] })
    }
    setDraft(undefined)
    setDrag(undefined)
  }

  function doubleClick(e: React.MouseEvent<HTMLCanvasElement>) {
    if (!isCircuit) return
    const r = e.currentTarget.getBoundingClientRect()
    const p = proj.world(point(e.clientX - r.left, e.clientY - r.top))
    if (wireAnchor && wireAnchor.length >= 2) {
      commitCircuitWire(wireAnchor)
      return
    }
    const target = hit(liveScene, p, proj.unit)
    if (target) {
      const toggled = toggleSwitchItem(liveScene, target.id)
      if (toggled) {
        change(commit(doc, toggled, [target.id]))
      }
    }
  }

  const circuitTelemetry = isCircuit ? circuitSim?.telemetry : undefined
  const scopeItem = isCircuit
    ? (active.items.find((i) => i.id === selection[0] && isCircuitComponent(i.kind)) ??
      active.items.find((i) => isCircuitComponent(i.kind) && i.kind !== 'ground'))
    : undefined

  const center = point(size.width / 2, size.height / 2)
  const step = gridInterval(proj.unit)
  const ready = !pending && !result?.error
  return (
    <main className="stage">
      <canvas ref={base} aria-hidden="true" />
      <canvas
        ref={canvas}
        tabIndex={0}
        aria-label={t(...names[mode])}
        data-ready={ready}
        className={
          drag?.action === 'pan'
            ? 'grabbing'
            : tool === 'pan'
              ? 'pan'
              : hoverJunction
                ? 'pointer'
                : placing || wireAnchor || hoverPin
                  ? 'place'
                  : tool
        }
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onDoubleClick={doubleClick}
        onKeyDown={(e) => {
          if (isCircuit && wireAnchor && (e.key === 'Tab' || e.key.toLowerCase() === 'f')) {
            e.preventDefault()
            setWireFlip((v) => !v)
          }
        }}
        onPointerCancel={() => {
          setDraft(undefined)
          setDrag(undefined)
        }}
        onPointerLeave={() => {
          if (!drag) setCursor(undefined)
        }}
        onContextMenu={(e) => e.preventDefault()}
      />
      <div className="top-left hud">
        {!showLeft && (
          <Button label={t('打开元件库', 'Show elements')} onClick={() => openPanel(true)}>
            <PanelLeftOpen />
          </Button>
        )}
      </div>
      <div className="top-right hud">
        {isGravity && (
          <>
            <Button
              label={t('引力场矢量', 'Gravity field')}
              aria-pressed={showField}
              onClick={() => setShowField((v) => !v)}
            >
              <Compass />
            </Button>
            <Button
              label={t('速度与受力矢量', 'Velocity & force vectors')}
              aria-pressed={showVectors}
              onClick={() => setShowVectors((v) => !v)}
            >
              <ArrowUpRight />
            </Button>
          </>
        )}
        {isCircuit && (
          <>
            <Button
              label={t('电流流向动画', 'Current flow')}
              aria-pressed={showFlow}
              onClick={() => setShowFlow((v) => !v)}
            >
              <Waves />
            </Button>
            <Button
              label={t('实时示波器', 'Oscilloscope')}
              aria-pressed={showScope}
              onClick={() => setShowScope((v) => !v)}
            >
              <Activity />
            </Button>
          </>
        )}
        <Button
          label={t('网格', 'Grid')}
          aria-pressed={display.grid}
          onClick={() => toggle('grid')}
        >
          <Grid2X2 />
        </Button>
        <Button
          label={t('元件标签', 'Labels')}
          aria-pressed={display.labels}
          onClick={() => toggle('labels')}
        >
          <Tags />
        </Button>
        {!showRight && (
          <Button label={t('打开属性', 'Show properties')} onClick={() => openPanel(false)}>
            <PanelRightOpen />
          </Button>
        )}
      </div>
      {hint && (
        <div className="hint">
          {hint} <kbd>Esc</kbd>
        </div>
      )}
      {isGravity &&
        boundaryWarning.length > 0 &&
        (() => {
          const namesList = boundaryWarning
            .map((id) => {
              const found = scene.items.find((i) => i.id === id)
              return found ? displayName(found, t) : t('质点', 'body')
            })
            .join('、')
          return (
            <div className="boundary-alert" role="alertdialog" aria-live="assertive">
              <div className="boundary-alert-head">
                <AlertTriangle />
                <strong>
                  {boundaryWarning.length === 1
                    ? t(
                        `质点「${namesList}」已超出当前画布 250% 范围`,
                        `Body "${namesList}" exceeded 250% of the canvas`,
                      )
                    : t(
                        `${boundaryWarning.length} 个质点已超出当前画布 250% 范围`,
                        `${boundaryWarning.length} bodies exceeded 250% of the canvas`,
                      )}
                </strong>
                <Button
                  label={t('保持暂停并关闭提示', 'Dismiss and stay paused')}
                  onClick={() => setBoundaryWarning([])}
                >
                  <X />
                </Button>
              </div>
              <p>
                {t(
                  '模拟已自动暂停。继续运行后，质点超出画布 500% 范围时将被自动删除，请选择下一步操作：',
                  'Simulation paused. Bodies beyond 500% will be deleted automatically. Choose your next action:',
                )}
              </p>
              <div className="boundary-alert-actions">
                <button
                  type="button"
                  className="outline"
                  onClick={() => {
                    change({ view: fit(liveScene, size) })
                    if (simRef.current) {
                      for (const id of boundaryWarning) simRef.current.warnedIds.delete(id)
                    }
                    setBoundaryWarning([])
                  }}
                >
                  <Maximize />
                  {t('适合视野查看', 'Fit view')}
                </button>
                <button
                  type="button"
                  className="outline danger"
                  onClick={() => {
                    const sim = simRef.current
                    if (sim) {
                      const removed = removeBodiesById(sim, boundaryWarning)
                      const removedSet = new Set(removed)
                      if (selection.some((id) => removedSet.has(id))) {
                        change({ selection: selection.filter((id) => !removedSet.has(id)) })
                      }
                      gravity?.onSyncLive(applyBodiesToItems(scene.items, sim.bodies), sim.time)
                      setSimTick((n) => n + 1)
                      if (removed.length > 0) {
                        gravity?.onNotify?.(
                          removed.length === 1
                            ? t(`已删除质点：${namesList}`, `Deleted body: ${namesList}`)
                            : t(
                                `已删除 ${removed.length} 个越界质点`,
                                `Deleted ${removed.length} bodies`,
                              ),
                        )
                      }
                    }
                    setBoundaryWarning([])
                  }}
                >
                  <Trash2 />
                  {t('删除越界质点', 'Delete body')}
                </button>
                <button
                  type="button"
                  className="outline"
                  onClick={() => {
                    setBoundaryWarning([])
                    gravity?.onReset()
                  }}
                >
                  <RotateCcw />
                  {t('重置 (t=0)', 'Reset')}
                </button>
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    setBoundaryWarning([])
                    gravity?.onResume()
                  }}
                >
                  <Play />
                  {t('继续模拟', 'Continue')}
                </button>
              </div>
            </div>
          )
        })()}
      {result?.error && (
        <div className="error" role="alert">
          {result.error === 'large'
            ? t(
                '场源数量超出实时模拟上限，请减少元件。',
                'Too many field sources. Remove some elements to simulate.',
              )
            : t('模拟加载失败，请刷新页面。', 'Simulation failed. Reload the page.')}
        </div>
      )}
      {!scene.items.length && !placing && (
        <div className="empty">
          <Scan />
          {t(
            '从元件库选择工具，在画布上放置元件',
            'Choose a tool and click the canvas to place an element.',
          )}
        </div>
      )}
      {isCircuit && showScope && circuitSim && (
        <CircuitScope
          item={scopeItem}
          samples={scopeItem ? (circuitSim.history.get(scopeItem.id) ?? []) : []}
          reading={scopeItem ? circuitSim.readings.get(scopeItem.id) : undefined}
          dark={display.dark}
          t={t}
          onClose={() => setShowScope(false)}
        />
      )}
      <div className="scale" style={{ width: step * proj.unit }}>
        {step} mm
      </div>
      <div className="zoom hud">
        <Button
          label={t('缩小', 'Zoom out')}
          onClick={() => change({ view: zoomAt(size, view, mode, center, 1 / 1.2) })}
        >
          <Minus />
        </Button>
        <Button
          label={t('恢复 100%', 'Actual size')}
          onClick={() => change({ view: { ...view, zoom: 1 } })}
        >
          {Math.round(view.zoom * 100)}%
        </Button>
        <Button
          label={t('放大', 'Zoom in')}
          onClick={() => change({ view: zoomAt(size, view, mode, center, 1.2) })}
        >
          <Plus />
        </Button>
        <span className="divider" />
        <Button
          label={t('适合窗口', 'Fit view')}
          onClick={() => change({ view: fit(active, size) })}
        >
          <Maximize />
        </Button>
      </div>
      <footer>
        <span>
          <i
            className={
              isGravity
                ? playing
                  ? 'running'
                  : 'ready'
                : isCircuit
                  ? circuitTelemetry?.shortCircuit
                    ? 'warn'
                    : circuitPlaying
                      ? 'running'
                      : 'ready'
                  : ready && !result?.capped
                    ? 'ready'
                    : ''
            }
          />
          {isGravity
            ? playing
              ? t('模拟运行中', 'Running')
              : telemetry && telemetry.time > 0
                ? t('已暂停', 'Paused')
                : t('模拟就绪', 'Ready')
            : isCircuit
              ? circuitTelemetry?.shortCircuit
                ? t('检测到电源短路！', 'Short circuit!')
                : circuitPlaying
                  ? t('电路实时仿真中', 'Simulating')
                  : t('仿真已暂停', 'Paused')
              : result?.error
                ? t('模拟中断', 'Stopped')
                : pending
                  ? t('计算中', 'Calculating')
                  : result?.capped
                    ? t('已达光路上限，请降低密度', 'Ray limit reached. Reduce density.')
                    : t('模拟就绪', 'Ready')}
        </span>
        {isCircuit && circuitTelemetry ? (
          <>
            <span>
              {circuitTelemetry.componentCount} {t('个元件', 'parts')} ·{' '}
              {circuitTelemetry.wireCount} {t('根导线', 'wires')} · {circuitTelemetry.nodeCount}{' '}
              {t('个节点', 'nodes')}
            </span>
            <span className="telemetry">t = {formatTime(circuitTelemetry.time)}</span>
          </>
        ) : (
          <span>
            {active.items.length} {isGravity ? t('个质点', 'bodies') : t('个元件', 'elements')}
          </span>
        )}
        {mode === 'optical' && result && (
          <span>
            {result.data.length / 6} {t('条光线段', 'segments')}
          </span>
        )}
        {isGravity && telemetry && (
          <>
            <span className="telemetry">t = {telemetry.time.toFixed(2)} s</span>
            <span
              className="telemetry"
              title={`Px = ${telemetry.px.toFixed(1)}, Py = ${telemetry.py.toFixed(1)}, Ek = ${telemetry.kineticEnergy.toFixed(0)}, Ep = ${telemetry.potentialEnergy.toFixed(0)}, E = ${telemetry.totalEnergy.toFixed(0)}`}
            >
              {t('总动量', '|P|')} {telemetry.momentum.toFixed(1)}
              {' · '}
              {t('碰撞', 'Hits')} {telemetry.collisions}
            </span>
          </>
        )}
        <span className="coords">
          X {cursor ? cursor.x.toFixed(1) : '—'}　Y {cursor ? cursor.y.toFixed(1) : '—'} mm
        </span>
      </footer>
    </main>
  )
}
