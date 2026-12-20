// SPDX-License-Identifier: GPL-3.0-only

import { useEffect, useRef, useState, type CSSProperties } from 'react'
import {
  BookOpen,
  Check,
  ChevronDown,
  Eraser,
  FilePlus2,
  FolderOpen,
  Hand,
  MousePointer2,
  Pause,
  Play,
  Redo2,
  RotateCcw,
  Save,
  StepForward,
  Undo2,
} from 'lucide-react'
import { shortcut } from '../browser'
import { names, type T } from '../i18n/catalog'
import { examples } from '../scene/examples'
import { step, type Workspace } from '../scene/history'
import { densitySettings, type Mode, type Tool } from '../scene/model'
import { Button } from './Controls'

const tools = ['select', 'pan', 'delete'] as const
const icons = [MousePointer2, Hand, Eraser]
const densityLabel: Record<Mode, (t: T) => string> = {
  optical: (t) => t('光线密度', 'Ray density'),
  electromagnetic: (t) => t('场线密度', 'Field lines'),
  gravitational: (t) => t('模拟倍速 %', 'Speed %'),
  circuit: (t) => t('时间速率', 'Time speed'),
}

export type SceneAction = 'open' | number

export type GravityToolbarProps = {
  playing: boolean
  elapsed: number
  restitution: number
  onTogglePlay: () => void
  onStep: () => void
  onReset: () => void
  onRestitution: (value: number) => void
}

export type CircuitToolbarProps = {
  playing: boolean
  elapsed: number
  onTogglePlay: () => void
  onStep: () => void
  onReset: () => void
}

type Props = {
  t: T
  mode: Mode
  doc: Workspace
  title: string
  change: (patch: Partial<Workspace>) => void
  choose: (tool: Tool) => void
  request: (action: SceneAction) => void
  save: () => void
  gravity?: GravityToolbarProps
  circuit?: CircuitToolbarProps
}

export function Toolbar({
  t,
  mode,
  doc,
  title,
  change,
  choose,
  request,
  save,
  gravity,
  circuit,
}: Props) {
  const { scene, tool } = doc
  const { min, max } = densitySettings[mode]
  const [menu, setMenu] = useState(false)
  const popup = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!menu) return
    function hide(e: PointerEvent) {
      if (!popup.current?.contains(e.target as Node)) setMenu(false)
    }
    function keydown(e: KeyboardEvent) {
      if (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o'))
        setMenu(false)
    }
    window.addEventListener('pointerdown', hide)
    window.addEventListener('keydown', keydown)
    return () => {
      window.removeEventListener('pointerdown', hide)
      window.removeEventListener('keydown', keydown)
    }
  }, [menu])

  return (
    <div className="toolbar">
      <div ref={popup} className="picker">
        <Button
          label={t('示例场景', 'Examples')}
          aria-expanded={menu}
          onClick={() => setMenu(!menu)}
        >
          <BookOpen />
          <strong>{title || t('未命名', 'Untitled')}</strong>
          <ChevronDown />
        </Button>
        {menu && (
          <div className="menu">
            <h3>{t('示例场景', 'Examples')}</h3>
            {examples[mode].map(([a, b], index) => (
              <button
                key={a}
                onClick={() => {
                  setMenu(false)
                  request(index)
                }}
              >
                {t(a, b)}
                {[a, b].includes(scene.name) && <Check />}
              </button>
            ))}
          </div>
        )}
      </div>
      <i className="divider" />
      <Button label={t('新建空白场景', 'New blank scene')} onClick={() => request(-1)}>
        <FilePlus2 />
      </Button>
      <Button
        label={t('打开场景', 'Open scene') + ' · ' + shortcut + 'O'}
        onClick={() => request('open')}
      >
        <FolderOpen />
      </Button>
      <Button label={t('保存场景', 'Save scene') + ' · ' + shortcut + 'S'} onClick={save}>
        <Save />
      </Button>
      <i className="divider" />
      <Button
        label={t('撤销', 'Undo') + ' · ' + shortcut + 'Z'}
        disabled={!doc.past.length}
        onClick={() => change(step(doc))}
      >
        <Undo2 />
      </Button>
      <Button
        label={t('重做', 'Redo') + ' · ' + shortcut + '⇧Z'}
        disabled={!doc.future.length}
        onClick={() => change(step(doc, true))}
      >
        <Redo2 />
      </Button>
      <i className="divider" />
      {tools.map((id, n) => {
        const Icon = icons[n]
        return (
          <Button
            key={id}
            label={t(...names[id])}
            aria-pressed={tool === id}
            onClick={() => choose(id)}
          >
            <Icon />
          </Button>
        )
      })}
      {mode === 'gravitational' && gravity && (
        <>
          <i className="divider" />
          <div className="sim-controls">
            <Button
              label={
                gravity.playing
                  ? t('暂停模拟 · Space', 'Pause · Space')
                  : t('开始模拟 · Space', 'Play · Space')
              }
              className={gravity.playing ? 'sim-active' : 'sim-play'}
              onClick={gravity.onTogglePlay}
            >
              {gravity.playing ? <Pause /> : <Play />}
              <span>{gravity.playing ? t('暂停', 'Pause') : t('运行', 'Play')}</span>
            </Button>
            <Button
              label={t('单步演进', 'Step forward')}
              disabled={gravity.playing}
              onClick={gravity.onStep}
            >
              <StepForward />
            </Button>
            <Button
              label={t('重置到初始状态 (t = 0)', 'Reset to t = 0')}
              disabled={!gravity.playing && gravity.elapsed === 0}
              onClick={gravity.onReset}
            >
              <RotateCcw />
            </Button>
            <select
              className="collision-mode"
              aria-label={t('碰撞模式', 'Collision mode')}
              value={gravity.restitution}
              onChange={(e) => gravity.onRestitution(Number(e.target.value))}
            >
              <option value={1}>{t('完全弹性碰撞 (e=1)', 'Elastic (e=1)')}</option>
              <option value={0}>{t('完全非弹性碰撞 (e=0)', 'Inelastic (e=0)')}</option>
            </select>
          </div>
        </>
      )}
      {mode === 'circuit' && circuit && (
        <>
          <i className="divider" />
          <div className="sim-controls">
            <Button
              label={
                circuit.playing
                  ? t('暂停仿真 · Space', 'Pause · Space')
                  : t('运行仿真 · Space', 'Run · Space')
              }
              className={circuit.playing ? 'sim-active' : 'sim-play'}
              onClick={circuit.onTogglePlay}
            >
              {circuit.playing ? <Pause /> : <Play />}
              <span>{circuit.playing ? t('暂停', 'Pause') : t('仿真', 'Run')}</span>
            </Button>
            <Button
              label={t('单步仿真', 'Step forward')}
              disabled={circuit.playing}
              onClick={circuit.onStep}
            >
              <StepForward />
            </Button>
            <Button label={t('重置状态 (t = 0)', 'Reset to t = 0')} onClick={circuit.onReset}>
              <RotateCcw />
            </Button>
          </div>
        </>
      )}
      <div className="density">
        <label htmlFor="density">{densityLabel[mode](t)}</label>
        <input
          id="density"
          style={{ '--value': ((doc.density - min) / (max - min)) * 100 + '%' } as CSSProperties}
          type="range"
          min={min}
          max={max}
          value={doc.density}
          onChange={(e) => change({ density: +e.target.value })}
        />
        <input
          type="number"
          key={mode + doc.density}
          defaultValue={doc.density}
          min={min}
          max={max}
          aria-label={densityLabel[mode](t)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
          onBlur={(e) => {
            const value = Math.min(max, Math.max(min, Math.round(+e.target.value)))
            change({ density: value })
            e.target.value = String(value)
          }}
        />
      </div>
    </div>
  )
}
