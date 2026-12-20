// SPDX-License-Identifier: GPL-3.0-only

import {
  CircleHelp,
  CircuitBoard,
  Download,
  Globe2,
  Moon,
  Orbit,
  Sun,
  Triangle,
  Zap,
} from 'lucide-react'
import { names, type T } from '../i18n/catalog'
import { modes, type Mode } from '../scene/model'
import { version } from '../version'
import { Button } from './Controls'

const tabs = [Triangle, Zap, Orbit, CircuitBoard]

type Props = {
  t: T
  mode: Mode
  unsaved: boolean[]
  english: boolean
  dark: boolean
  onMode: (mode: Mode) => void
  onAbout: () => void
  onLanguage: () => void
  onTheme: () => void
  onExport: () => void
}

export function Header({
  t,
  mode,
  unsaved,
  english,
  dark,
  onMode,
  onAbout,
  onLanguage,
  onTheme,
  onExport,
}: Props) {
  return (
    <header>
      <button className="brand" onClick={onAbout}>
        <img src="/lightdraw.svg" alt="" />
        <span>
          LightDraw <small>{version}</small>
        </span>
      </button>
      <nav>
        {modes.map((m, j) => {
          const Icon = tabs[j]
          return (
            <button
              key={m}
              aria-label={t(...names[m])}
              aria-description={unsaved[j] ? t('未保存', 'Unsaved') : undefined}
              aria-pressed={mode === m}
              onClick={() => onMode(m)}
            >
              <Icon />
              {t(...names[m])}
              {unsaved[j] && <b className="dirty" aria-label={t('未保存', 'Unsaved')} />}
            </button>
          )
        })}
      </nav>
      <div className="actions">
        <Button label={t('使用英语', '切换至中文')} onClick={onLanguage}>
          <Globe2 />
          <span>{english ? 'EN' : '简中'}</span>
        </Button>
        <Button
          label={dark ? t('浅色主题', 'Light theme') : t('深色主题', 'Dark theme')}
          onClick={onTheme}
        >
          {dark ? <Sun /> : <Moon />}
        </Button>
        <Button label={t('使用帮助', 'Help')} onClick={onAbout}>
          <CircleHelp />
        </Button>
        <i className="divider" />
        <Button label={t('导出 PNG', 'Export PNG')} className="primary" onClick={onExport}>
          <Download />
          <span>{t('导出 PNG', 'Export PNG')}</span>
        </Button>
      </div>
    </header>
  )
}
