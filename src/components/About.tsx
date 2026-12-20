// SPDX-License-Identifier: GPL-3.0-only

import { license } from '../../package.json'
import { shortcut } from '../browser'
import type { T } from '../i18n/catalog'
import { version } from '../version'

export function About({ t }: { t: T }) {
  return (
    <>
      <div className="brand">
        <img src="/lightdraw.svg" alt="" />
        LightDraw <small>v{version}</small>
      </div>
      <p>
        {t(
          '光绘课堂在浏览器内计算光路与电磁场，场景文件留在本机。模拟用于教学演示。',
          'LightDraw simulates ray optics and static fields in the browser. Your files stay on this device. Designed for teaching.',
        )}
      </p>
      <dl>
        <dt>{t('放置元件', 'Place')}</dt>
        <dd>
          {t(
            '在元件库选工具，点击一次或两次放置。按 Esc 取消。',
            'Choose a tool and click once or twice. Esc cancels.',
          )}
        </dd>
        <dt>{t('调整视图', 'View')}</dt>
        <dd>
          {t(
            '拖动空白处或按住右键平移，滚轮缩放。',
            'Drag empty space or right-drag to pan. Scroll to zoom.',
          )}
        </dd>
        <dt>{t('编辑元件', 'Edit')}</dt>
        <dd>
          {t(
            '拖动元件可移动，拖动白点可旋转。按住 Shift 多选或框选。',
            'Drag elements to move and white handles to rotate. Shift-click or Shift-drag to select several.',
          )}
        </dd>
        <dt>{t('快捷键', 'Keys')}</dt>
        <dd>
          {shortcut}Z {t('撤销', 'Undo')} · {shortcut}⇧Z {t('重做', 'Redo')} · {shortcut}O{' '}
          {t('打开', 'Open')} · {shortcut}S {t('保存', 'Save')}
        </dd>
      </dl>
      <p className="subtext">
        {t(
          '光线追迹、边界元法与毕奥–萨伐尔定律。创作灵感来自',
          'Ray tracing, boundary elements and the Biot–Savart law. Inspired by',
        )}{' '}
        <a href="https://github.com/ricktu288/ray-optics" target="_blank" rel="noreferrer">
          Ray Optics Simulation
        </a>
        .
      </p>
      <a href="https://github.com/MatinxHT/LightDraw" target="_blank" rel="noreferrer">
        GitHub
      </a>{' '}
      ·{' '}
      <a href="/LICENSE.txt" target="_blank" rel="noreferrer">
        {license}
      </a>
      {import.meta.env.PROD && (
        <>
          {' · '}
          <a href="/source.zip" download={`lightdraw-${version}-source.zip`}>
            {t('下载本版源码', 'Download source')}
          </a>
        </>
      )}
      <p className="subtext">
        © 2026 LightDraw contributors.{' '}
        {t(
          '可按 GPL 第 3 版条款修改和再分发。本软件不提供担保。',
          'You may modify and redistribute this software under GPL version 3 only. It comes without warranty.',
        )}{' '}
        {import.meta.env.PROD && (
          <a href="/THIRD_PARTY.txt" target="_blank" rel="noreferrer">
            {t('第三方许可', 'Third-party licenses')}
          </a>
        )}
      </p>
    </>
  )
}
