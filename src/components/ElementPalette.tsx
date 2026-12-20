// SPDX-License-Identifier: GPL-3.0-only

import type { CSSProperties } from 'react'
import { Box, PanelLeftClose } from 'lucide-react'
import { names, palette, type T } from '../i18n/catalog'
import type { Mode, Tool } from '../scene/model'
import { Button, Glyph } from './Controls'

export type MassDefaults = {
  mass: number
  radius: number
}

type Props = {
  mode: Mode
  tool: Tool
  t: T
  choose: (tool: Tool) => void
  close: () => void
  massDefaults?: MassDefaults
  onMassDefaults?: (next: MassDefaults) => void
}

export function ElementPalette({
  mode,
  tool,
  t,
  choose,
  close,
  massDefaults,
  onMassDefaults,
}: Props) {
  return (
    <aside className="left" data-mode={mode}>
      <div className="panel-head">
        <Box />
        {t('元件库', 'Elements')}
        <Button label={t('收起元件库', 'Close elements')} onClick={close}>
          <PanelLeftClose />
        </Button>
      </div>
      <div className="panel-body">
        {palette[mode].map(([a, b, list]) => (
          <section key={a}>
            <h3>{t(a, b)}</h3>
            <div className="palette">
              {list.map((id) => (
                <button
                  key={id}
                  aria-pressed={tool === id}
                  onClick={() => choose(id)}
                  title={t(...names[id])}
                >
                  <Glyph kind={id} />
                  <span>{t(...names[id])}</span>
                </button>
              ))}
            </div>
          </section>
        ))}
        {mode === 'gravitational' && massDefaults && onMassDefaults && (
          <section className="mass-defaults">
            <h3>{t('放置默认参数', 'Placement defaults')}</h3>
            <label className="preset-field">
              <span>
                {t('半径', 'Radius')} <strong>{massDefaults.radius} mm</strong>
              </span>
              <input
                type="range"
                min={4}
                max={60}
                step={1}
                style={
                  { '--value': ((massDefaults.radius - 4) / (60 - 4)) * 100 + '%' } as CSSProperties
                }
                value={massDefaults.radius}
                onChange={(e) =>
                  onMassDefaults({ ...massDefaults, radius: Number(e.target.value) })
                }
              />
            </label>
            <label className="preset-field">
              <span>{t('质量', 'Mass')}</span>
              <span className="inputbox">
                <input
                  type="number"
                  min={0.1}
                  max={100000}
                  step="any"
                  aria-label={t('默认质量', 'Default mass')}
                  value={massDefaults.mass}
                  onChange={(e) => {
                    const v = Number(e.target.value)
                    if (Number.isFinite(v) && v > 0) onMassDefaults({ ...massDefaults, mass: v })
                  }}
                />
                <small>kg</small>
              </span>
            </label>
            <div className="preset-chips">
              {[
                { label: t('轻 10', '10 kg'), mass: 10, radius: 14 },
                { label: t('中 60', '60 kg'), mass: 60, radius: 22 },
                { label: t('重 800', '800 kg'), mass: 800, radius: 30 },
              ].map((p) => (
                <button
                  key={p.mass}
                  type="button"
                  aria-pressed={massDefaults.mass === p.mass && massDefaults.radius === p.radius}
                  onClick={() => onMassDefaults({ mass: p.mass, radius: p.radius })}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </section>
        )}
        {mode !== 'optical' && (
          <p className="subtext">
            {mode === 'electromagnetic'
              ? t(
                  '蓝色渲染电场线（点电荷/带电平板），绿色渲染磁感线（导线/线圈）。选中元件可在右侧编辑参数。',
                  'Electric field lines render in blue (charges/plates) and magnetic field lines in green (wires/loops). Select an element to edit its parameters.',
                )
              : mode === 'circuit'
                ? t(
                    '点击画布放置元件（按 R 旋转 90°）。点击引脚或按 W 连线；实心圆点为结合点（点击可查看 KCL 流入/流出电流），虚接导线自动以半圆弧跨接。双击开关切通断，可直拖滑片。',
                    'Click canvas to place parts (R rotates 90°). Click pins or press W to wire; click solid junction dots to inspect KCL currents, non-connected crossings jump automatically.',
                  )
                : t(
                    '点击画布放置质点位置，拖动或移动鼠标确定初始速度的大小与方向，再次点击或松开完成新增。',
                    'Click to set position, drag or move to set initial velocity magnitude and direction, then click or release to place.',
                  )}
          </p>
        )}
      </div>
    </aside>
  )
}
