// SPDX-License-Identifier: GPL-3.0-only

import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Layers3, SlidersHorizontal, X } from 'lucide-react'
import { download, readPreference, writePreference } from './browser'
import { Canvas } from './canvas/Canvas'
import type { Display } from './canvas/render'
import { About } from './components/About'
import { Button } from './components/Controls'
import { ElementPalette, type MassDefaults } from './components/ElementPalette'
import { Header } from './components/Header'
import { Inspector } from './components/Inspector'
import { Toolbar, type SceneAction } from './components/Toolbar'
import { displayName, en, zh, type T } from './i18n/catalog'
import { example } from './scene/examples'
import { commit, defaultView, dirty, step, workspace, type Workspace } from './scene/history'
import {
  CIRCUIT_GRID,
  isCircuitComponent,
  modes,
  point,
  removeItems,
  transform,
  type Item,
  type Mode,
  type Tool,
} from './scene/model'
import { primary } from './canvas/geometry'
import { moveCircuitSelection } from './canvas/circuitInteraction'
import type { ComponentReading, JunctionNode, WireReading } from './simulation/circuit'
import { MAX_BYTES, parseScene, serializeScene } from './scene/scene'

function initial(t: T) {
  return Object.fromEntries(
    modes.map((mode) => [mode, workspace(mode, example(mode, 0, t))]),
  ) as Record<Mode, Workspace>
}

export function App() {
  const [english, setEnglish] = useState(() => readPreference('lang') === 'en')
  const t = english ? en : zh
  const [display, setDisplay] = useState<Display>(() => ({
    dark: readPreference('theme') === 'dark',
    grid: true,
    labels: true,
  }))
  const [mode, setMode] = useState<Mode>('optical')
  const [docs, setDocs] = useState(() => initial(t))
  const doc = docs[mode]
  const { scene, selection, tool } = doc
  const title = displayName(scene, t)
  const [editing, setEditing] = useState(false)
  const [dialog, setDialog] = useState<SceneAction | 'about' | null>(null)
  const [toast, setToast] = useState('')
  const [cancel, setCancel] = useState(0)
  const [busy, setBusy] = useState(false)
  const [panels, setPanels] = useState(() => ({ left: innerWidth > 760, right: innerWidth > 960 }))
  const [gravityPlaying, setGravityPlaying] = useState(false)
  const [gravityRestitution, setGravityRestitution] = useState(1)
  const [gravityElapsed, setGravityElapsed] = useState(0)
  const [gravityLiveItems, setGravityLiveItems] = useState<Item[] | null>(null)
  const [gravityResetToken, setGravityResetToken] = useState(0)
  const [gravityStepToken, setGravityStepToken] = useState(0)
  const [massDefaults, setMassDefaults] = useState<MassDefaults>({ mass: 20, radius: 18 })
  const [circuitPlaying, setCircuitPlaying] = useState(true)
  const [circuitElapsed, setCircuitElapsed] = useState(0)
  const [circuitResetToken, setCircuitResetToken] = useState(0)
  const [circuitStepToken, setCircuitStepToken] = useState(0)
  const [circuitPlaceAngle, setCircuitPlaceAngle] = useState(0)
  const [circuitReadings, setCircuitReadings] = useState<Map<string, ComponentReading>>(
    () => new Map(),
  )
  const [circuitWireReadings, setCircuitWireReadings] = useState<Map<string, WireReading>>(
    () => new Map(),
  )
  const [circuitJunctions, setCircuitJunctions] = useState<JunctionNode[]>([])
  const [selectedJunctionKey, setSelectedJunctionKey] = useState<string | null>(null)
  const [circuitHasAc, setCircuitHasAc] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const canvas = useRef<{ png: () => Promise<Blob> }>(null)
  const modal = useRef<HTMLDialogElement>(null)
  const unsaved = modes.map((m) => dirty(docs[m]) || (m === mode && editing))

  function change(patch: Partial<Workspace>) {
    if (patch.selection && patch.selection.length > 0) setSelectedJunctionKey(null)
    setDocs((all) => ({ ...all, [mode]: { ...all[mode], ...patch } }))
  }
  function choose(tool: Tool) {
    setCancel((n) => n + 1)
    if (mode === 'gravitational' && tool !== 'select' && tool !== 'pan') setGravityPlaying(false)
    change({ tool })
    if (innerWidth <= 760) setPanels({ left: false, right: false })
  }
  function toggle(prop: keyof Display) {
    if (prop === 'dark') writePreference('theme', display.dark ? 'light' : 'dark')
    setDisplay((prev) => ({ ...prev, [prop]: !prev[prop] }))
  }
  function panel(left: boolean, open: boolean) {
    setPanels((prev) =>
      innerWidth <= 760
        ? { left: open && left, right: open && !left }
        : { ...prev, [left ? 'left' : 'right']: open },
    )
  }

  function report(error: unknown) {
    setToast(error instanceof Error ? error.message : t('操作失败', 'Action failed'))
  }
  function save() {
    try {
      download(
        new Blob(
          [
            serializeScene(
              {
                ...scene,
                name: title,
                items: scene.items.map((i) =>
                  i.exampleName ? { ...i, name: displayName(i, t) } : i,
                ),
              },
              mode,
            ),
          ],
          { type: 'application/json' },
        ),
        (title || mode) + '.lightdraw.json',
      )
      change({ saved: scene })
      setToast(t('已发起场景下载', 'Scene download started'))
      return true
    } catch (e) {
      report(e)
      return false
    }
  }
  async function exportImage() {
    try {
      if (canvas.current) download(await canvas.current.png(), (title || mode) + '.png')
    } catch (e) {
      report(e)
    }
  }
  async function load(f: File) {
    setBusy(true)
    try {
      if (f.size > MAX_BYTES) throw new Error(t('文件不能超过 16 MiB', 'File exceeds 16 MiB'))
      const next = parseScene(await f.text(), mode)
      const opened = workspace(mode, next)
      change({ ...opened, selection: [], density: doc.density })
      setToast(t('已打开场景', 'Scene opened'))
    } catch (e) {
      report(e)
    } finally {
      setBusy(false)
    }
  }
  function execute(action: SceneAction, saving = false) {
    setDialog(null)
    setCancel((n) => n + 1)
    setGravityPlaying(false)
    if (action === 'open') {
      file.current?.click()
      return
    }
    const next = example(mode, action, t)
    const replacement = workspace(mode, next)
    const state = commit(doc, next, replacement.selection)
    if (mode === 'circuit') {
      setSelectedJunctionKey(null)
      setCircuitResetToken((n) => n + 1)
    }
    change({
      ...state,
      saved: action === -1 ? (saving ? scene : doc.saved) : next,
      view: defaultView,
      tool: 'select',
    })
  }
  function request(action: SceneAction) {
    if (dirty(doc)) setDialog(action)
    else execute(action)
  }

  function shortcuts(e: KeyboardEvent) {
    if (dialog !== null || busy || e.isComposing) return
    const input = e.target instanceof HTMLInputElement && ['text', 'number'].includes(e.target.type)
    const cmd = e.metaKey || e.ctrlKey
    const key = e.key.toLowerCase()
    if (cmd && ['o', 's'].includes(key)) {
      e.preventDefault()
      if (input)
        flushSync(() => {
          ;(e.target as HTMLElement).blur()
        })
      if (key === 's') latest.current.save()
      else latest.current.request('open')
      return
    }
    if (input || (!cmd && e.target instanceof HTMLSelectElement)) return
    if (cmd && (key === 'z' || key === 'y')) {
      e.preventDefault()
      setGravityPlaying(false)
      change(step(doc, key === 'y' || e.shiftKey))
      return
    }
    if (e.key === 'Escape') {
      choose('select')
      return
    }
    if (cmd || e.altKey) return
    if (e.code === 'Space' && mode === 'gravitational') {
      e.preventDefault()
      setGravityPlaying((p) => !p)
      return
    }
    if (e.code === 'Space' && mode === 'circuit') {
      e.preventDefault()
      setCircuitPlaying((p) => !p)
      return
    }
    if (key === 'w' && mode === 'circuit') {
      choose('circuitWire')
      return
    }
    if (key === 'r' && mode === 'circuit') {
      e.preventDefault()
      if (tool !== 'select' && tool !== 'pan' && tool !== 'delete' && tool !== 'circuitWire') {
        setCircuitPlaceAngle((a) => (a + 90) % 360)
      } else if (selection.length > 0) {
        const { pivot } = primary(scene, selection)
        const rotatable = selection.filter((id) => {
          const it = scene.items.find((x) => x.id === id)
          return it && isCircuitComponent(it.kind)
        })
        if (rotatable.length > 0) {
          change(commit(doc, transform(scene, rotatable, pivot, point(0, 0), 90)))
        }
      }
      return
    }
    if (key === 'v') choose('select')
    if (key === 'h') choose('pan')
    if (!selection.length) return
    if (key === 'delete' || key === 'backspace') {
      e.preventDefault()
      if (mode === 'gravitational') setGravityPlaying(false)
      const baseScene =
        mode === 'gravitational' && gravityLiveItems ? { ...scene, items: gravityLiveItems } : scene
      change(commit(doc, removeItems(baseScene, selection), []))
    }
    if (e.key.startsWith('Arrow')) {
      e.preventDefault()
      if (mode === 'gravitational') setGravityPlaying(false)
      const baseScene =
        mode === 'gravitational' && gravityLiveItems ? { ...scene, items: gravityLiveItems } : scene
      const n = mode === 'circuit' ? CIRCUIT_GRID : e.shiftKey ? 10 : 1
      const dx = key === 'arrowleft' ? -n : key === 'arrowright' ? n : 0
      const dy = key === 'arrowup' ? -n : key === 'arrowdown' ? n : 0
      const ySign = mode === 'optical' || mode === 'circuit' ? 1 : -1
      change(
        commit(
          doc,
          mode === 'circuit'
            ? moveCircuitSelection(baseScene, selection, point(dx, dy * ySign))
            : transform(baseScene, selection, point(0, 0), point(dx, dy * ySign)),
        ),
      )
    }
  }
  const latest = useRef({ save, request, shortcuts })
  latest.current = { save, request, shortcuts }

  useEffect(() => {
    document.documentElement.lang = english ? 'en' : 'zh-CN'
    document.title = english ? 'LightDraw · Physics Lab' : '光绘课堂 · LightDraw'
    writePreference('lang', english ? 'en' : 'zh')
  }, [english])
  useEffect(() => {
    const color = display.dark ? '#151c28' : '#ffffff'
    document.body.style.backgroundColor = color
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color)
  }, [display.dark])
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(''), 3600)
    return () => clearTimeout(timer)
  }, [toast])
  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      latest.current.shortcuts(e)
    }
    const narrow = matchMedia('(max-width: 760px)')
    const resize = () => setPanels({ left: !narrow.matches, right: innerWidth > 960 })
    narrow.addEventListener('change', resize)
    window.addEventListener('keydown', keydown)
    return () => {
      window.removeEventListener('keydown', keydown)
      narrow.removeEventListener('change', resize)
    }
  }, [])
  const needsGuard = unsaved.some(Boolean)
  useEffect(() => {
    if (!needsGuard) return
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [needsGuard])
  useEffect(() => {
    if (dialog !== null) modal.current?.showModal()
    else modal.current?.close()
  }, [dialog])

  return (
    <div className={'app ' + (display.dark ? 'dark' : 'light') + (english ? ' en' : '')}>
      <Header
        {...{ mode, unsaved, t, english }}
        dark={display.dark}
        onMode={(m) => {
          setGravityPlaying(false)
          setMode(m)
          if (innerWidth <= 760) setPanels({ left: false, right: false })
        }}
        onLanguage={() => setEnglish(!english)}
        onTheme={() => toggle('dark')}
        onAbout={() => setDialog('about')}
        onExport={exportImage}
      />
      <Toolbar
        key={mode}
        {...{ mode, doc, title, t, change, choose, request, save }}
        gravity={
          mode === 'gravitational'
            ? {
                playing: gravityPlaying,
                elapsed: gravityElapsed,
                restitution: gravityRestitution,
                onTogglePlay: () => setGravityPlaying((p) => !p),
                onStep: () => setGravityStepToken((n) => n + 1),
                onReset: () => {
                  setGravityPlaying(false)
                  setGravityResetToken((n) => n + 1)
                },
                onRestitution: setGravityRestitution,
              }
            : undefined
        }
        circuit={
          mode === 'circuit'
            ? {
                playing: circuitPlaying,
                elapsed: circuitElapsed,
                onTogglePlay: () => setCircuitPlaying((p) => !p),
                onStep: () => setCircuitStepToken((n) => n + 1),
                onReset: () => setCircuitResetToken((n) => n + 1),
              }
            : undefined
        }
      />
      <input
        type="file"
        ref={file}
        accept=".json,application/json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void load(f)
        }}
      />
      <div className="workspace">
        {panels.left && (
          <ElementPalette
            {...{ mode, tool, choose, t }}
            close={() => panel(true, false)}
            massDefaults={mode === 'gravitational' ? massDefaults : undefined}
            onMassDefaults={mode === 'gravitational' ? setMassDefaults : undefined}
          />
        )}
        <Canvas
          key={mode}
          {...{ mode, doc, change, display, toggle, t, cancel }}
          canvasRef={canvas}
          showLeft={panels.left}
          showRight={panels.right}
          openPanel={(left) => panel(left, true)}
          gravity={
            mode === 'gravitational'
              ? {
                  playing: gravityPlaying,
                  restitution: gravityRestitution,
                  resetToken: gravityResetToken,
                  stepToken: gravityStepToken,
                  defaults: massDefaults,
                  onPause: () => setGravityPlaying(false),
                  onResume: () => setGravityPlaying(true),
                  onReset: () => {
                    setGravityPlaying(false)
                    setGravityResetToken((n) => n + 1)
                  },
                  onSyncLive: (items, elapsed) => {
                    setGravityLiveItems(items)
                    setGravityElapsed(elapsed)
                  },
                  onNotify: setToast,
                }
              : undefined
          }
          circuit={
            mode === 'circuit'
              ? {
                  playing: circuitPlaying,
                  resetToken: circuitResetToken,
                  stepToken: circuitStepToken,
                  placeAngle: circuitPlaceAngle,
                  selectedJunctionKey,
                  onSelectJunction: setSelectedJunctionKey,
                  onSyncReadings: (readings, wireReadings, junctionNodes, hasAc, elapsed) => {
                    setCircuitReadings(readings)
                    setCircuitWireReadings(wireReadings)
                    setCircuitJunctions(junctionNodes)
                    setCircuitHasAc(hasAc)
                    setCircuitElapsed(elapsed)
                  },
                }
              : undefined
          }
        />
        {panels.right && (
          <Inspector
            key={mode + 'inspector'}
            {...{ mode, doc, change, t }}
            close={() => panel(false, false)}
            onInput={setEditing}
            liveItems={mode === 'gravitational' ? gravityLiveItems : null}
            onBeforeGravityEdit={() => setGravityPlaying(false)}
            circuitReadings={mode === 'circuit' ? circuitReadings : undefined}
            circuitWireReadings={mode === 'circuit' ? circuitWireReadings : undefined}
            circuitHasAc={mode === 'circuit' ? circuitHasAc : undefined}
            selectedJunction={
              mode === 'circuit' && selectedJunctionKey
                ? (circuitJunctions.find((j) => j.key === selectedJunctionKey) ?? null)
                : null
            }
            onClearJunction={() => setSelectedJunctionKey(null)}
          />
        )}
      </div>
      <div className="mobile-tools">
        <button onClick={() => panel(true, !panels.left)}>
          <Layers3 />
          {t('元件库', 'Elements')}
        </button>
        <button onClick={() => panel(false, !panels.right)}>
          <SlidersHorizontal />
          {t('属性', 'Properties')}
        </button>
      </div>
      {toast && (
        <div className="toast" role="status" onClick={() => setToast('')}>
          {toast}
        </div>
      )}
      {busy && <div className="busy">{t('正在读取…', 'Reading…')}</div>}
      <dialog
        ref={modal}
        onCancel={() => setDialog(null)}
        onClick={(e) => {
          if (e.target === modal.current) setDialog(null)
        }}
      >
        <div className="modal">
          <Button className="close" label={t('关闭', 'Close')} onClick={() => setDialog(null)}>
            <X />
          </Button>
          {dialog === 'about' ? (
            <About t={t} />
          ) : (
            dialog !== null && (
              <>
                <h2>{t('保存当前更改？', 'Save changes?')}</h2>
                <p>
                  {title} {t('有未保存的更改。', 'has unsaved changes.')}
                </p>
                <div className="options">
                  <button onClick={() => setDialog(null)}>{t('取消', 'Cancel')}</button>
                  <button onClick={() => execute(dialog)}>{t('不保存', 'Discard')}</button>
                  <button
                    className="primary"
                    onClick={() => {
                      if (save()) execute(dialog, true)
                    }}
                  >
                    {t('保存', 'Save')}
                  </button>
                </div>
              </>
            )
          )}
        </div>
      </dialog>
    </div>
  )
}
