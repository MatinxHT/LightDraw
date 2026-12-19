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
  Grid2X2,
  Maximize,
  Minus,
  Plus,
  Tags,
  Scan,
  PanelLeftOpen,
  PanelRightOpen,
} from 'lucide-react'
import { displayName, names, nextName, type T } from '../i18n/catalog'
import { Button } from '../components/Controls'
import { bounds, fit, hit, primary, projection, selectionFor, zoomAt } from './geometry'
import { commit, type Workspace } from '../scene/history'
import {
  removeItems,
  angle,
  canRotate,
  distance,
  handle,
  isArc,
  hasRadius,
  isDisk,
  isPoint,
  kindOf,
  point,
  sub,
  toolItem,
  transform,
  type Tool,
  type Mode,
  type Point,
  type Scene,
} from '../scene/model'
import { draw, drawSimulation, drawElements, gridInterval, type Display } from './render'
import { useSimulation } from '../simulation/useSimulation'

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
}
type Drag = {
  action: 'pan' | 'move' | 'rotate' | 'box'
  start: Point
  pixel: Point
  ids: string[]
  pivot: Point
  center: Point
  pointer: number
}

function toolHint(tool: Tool, started: boolean, t: T) {
  if (tool === 'select') return ''
  if (tool === 'delete') return t('点击要删除的元件', 'Click an element to erase')
  if (tool === 'pan') return t('拖动画布以平移', 'Drag to pan')
  const kind = kindOf(tool)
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
}: Props) {
  const { view, scene, tool, selection, density } = doc
  const canvas = useRef<HTMLCanvasElement>(null)
  const base = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState({ width: 900, height: 610 })
  const [cursor, setCursor] = useState<Point>()
  const [start, setStart] = useState<Point>()
  const [draft, setDraft] = useState<Scene>()
  const [drag, setDrag] = useState<Drag>()
  const [ratio, setRatio] = useState(1)
  const proj = projection(size, view, mode)
  const placing = tool !== 'select' && tool !== 'pan' && tool !== 'delete'
  const active = draft ?? scene
  const { result, pending } = useSimulation(mode, active.items, density)
  const frame = { mode, t, scene: active, view: proj, selection, data: result?.data, ...display }
  const hint = toolHint(tool, !!start, t)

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
  }, [scene, tool, cancel])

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

  function context(el: HTMLCanvasElement) {
    const w = Math.round(size.width * ratio),
      h = Math.round(size.height * ratio)
    if (el.width !== w || el.height !== h) {
      el.width = w
      el.height = h
    }
    const c = el.getContext('2d')!
    c.setTransform(ratio, 0, 0, ratio, 0, 0)
    return c
  }
  // Handles and previews can change while a long integration is still in
  // progress. Keep the simulation layer intact until its replacement arrives.
  useLayoutEffect(() => {
    drawSimulation(context(base.current!), frame)
  }, [result, ratio, size, view, display.dark, display.grid])

  useLayoutEffect(() => {
    const preview =
      placing && start && cursor && distance(start, cursor) > 0
        ? toolItem(tool, start, cursor)
        : undefined
    drawElements(context(canvas.current!), {
      ...frame,
      preview: {
        item: preview,
        start,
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
    start || drag?.action === 'box' ? cursor : null,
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
    if (e.button !== 0 || tool === 'pan') {
      begin('pan')
      return
    }
    if (placing) {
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
    const { item, pivot } = primary(scene, selection)
    if (
      tool === 'select' &&
      item &&
      canRotate(item.kind) &&
      distance(handle(item), p) * proj.unit < 12
    ) {
      begin('rotate', selection, pivot)
      return
    }
    const target = hit(scene, p, proj.unit)
    if (tool === 'delete') {
      if (target) change({ ...commit(doc, removeItems(scene, [target.id]), []), tool: 'select' })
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
    const ids = selectionFor(scene, target.id)
    const included = selection.includes(target.id)
    if (e.shiftKey) {
      change({
        selection: included ? selection.filter((s) => !ids.includes(s)) : [...ids, ...selection],
      })
      return
    }
    const selected = included ? [target.id, ...selection.filter((s) => s !== target.id)] : ids
    change({ selection: selected })
    begin('move', selected)
  }
  function move(e: PointerEvent<HTMLCanvasElement>) {
    if (!e.isPrimary) return
    const pixel = local(e),
      p = proj.world(pixel)
    setCursor(p)
    if (!drag || drag.pointer !== e.pointerId) return
    if (drag.action === 'pan') {
      const shift = sub(pixel, drag.pixel)
      change({
        view: {
          ...view,
          center: sub(drag.center, point(shift.x / proj.unit, (shift.y * proj.sign) / proj.unit)),
        },
      })
    } else if (drag.action === 'move' || drag.action === 'rotate') {
      setDraft(moved(drag, p))
    }
  }
  function moved(d: Drag, p: Point) {
    if (distance(d.start, p) * proj.unit < 1) return scene
    if (d.action === 'move') return transform(scene, d.ids, d.pivot, sub(p, d.start))
    const degrees = angle(d.pivot, p) - angle(d.pivot, d.start)
    return transform(scene, d.ids, d.pivot, point(0, 0), degrees)
  }
  function up(e: PointerEvent<HTMLCanvasElement>) {
    if (!drag || drag.pointer !== e.pointerId) return
    const p = proj.world(local(e))
    if (drag.action === 'move' || drag.action === 'rotate') change(commit(doc, moved(drag, p)))
    if (drag.action === 'box') {
      const a = drag.start
      const ids = new Set(drag.ids)
      for (const i of scene.items) {
        const b = bounds(i)
        if (
          b.left >= Math.min(p.x, a.x) &&
          b.right <= Math.max(p.x, a.x) &&
          b.top >= Math.min(p.y, a.y) &&
          b.bottom <= Math.max(p.y, a.y)
        ) {
          for (const id of selectionFor(scene, i.id)) ids.add(id)
        }
      }
      change({ selection: [...ids] })
    }
    setDraft(undefined)
    setDrag(undefined)
  }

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
          drag?.action === 'pan' ? 'grabbing' : tool === 'pan' ? 'pan' : placing ? 'place' : tool
        }
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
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
          onClick={() => change({ view: fit(scene, size) })}
        >
          <Maximize />
        </Button>
      </div>
      <footer>
        <span>
          <i className={ready && !result?.capped ? 'ready' : ''} />
          {result?.error
            ? t('模拟中断', 'Stopped')
            : pending
              ? t('计算中', 'Calculating')
              : result?.capped
                ? t('已达光路上限，请降低密度', 'Ray limit reached. Reduce density.')
                : t('模拟就绪', 'Ready')}
        </span>
        <span>
          {scene.items.length} {t('个元件', 'elements')}
        </span>
        {mode === 'optical' && result && (
          <span>
            {result.data.length / 6} {t('条光线段', 'segments')}
          </span>
        )}
        <span className="coords">
          X {cursor ? cursor.x.toFixed(1) : '—'}　Y {cursor ? cursor.y.toFixed(1) : '—'} mm
        </span>
      </footer>
    </main>
  )
}
