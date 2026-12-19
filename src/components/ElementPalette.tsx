// SPDX-License-Identifier: GPL-3.0-only

import { Box, PanelLeftClose } from 'lucide-react'
import { names, palette, type T } from '../i18n/catalog'
import type { Mode, Tool } from '../scene/model'
import { Button, Glyph } from './Controls'

type Props = {
  mode: Mode
  tool: Tool
  t: T
  choose: (tool: Tool) => void
  close: () => void
}

export function ElementPalette({ mode, tool, t, choose, close }: Props) {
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
        {mode !== 'optical' && (
          <p className="subtext">
            {mode === 'electrostatic'
              ? t(
                  '选中点电荷或平板，在属性中设置电荷量或电势。',
                  'Select a charge or plate to edit its charge or potential.',
                )
              : t(
                  '选中导线或线圈，可在属性中调整电流与方向。',
                  'Select a wire or loop to edit current and direction.',
                )}
          </p>
        )}
      </div>
    </aside>
  )
}
