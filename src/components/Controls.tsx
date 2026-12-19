// SPDX-License-Identifier: GPL-3.0-only

import { type ButtonHTMLAttributes, type ReactNode } from 'react'
import type { Tool } from '../scene/model'

export function Button({
  label,
  children,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className={'btn ' + className}
      {...props}
    >
      {children}
    </button>
  )
}

export function Glyph({ kind }: { kind: Tool }) {
  let shape: ReactNode
  const gold = 'var(--gold)',
    cyan = 'var(--cyan)',
    green = 'var(--green)',
    lavender = 'var(--purple)'
  const rgb = ['#ff6172', '#3ed994', '#549aff']
  switch (kind) {
    case 'pointSource':
    case 'whitePoint':
      shape = (
        <>
          {Array.from({ length: 12 }, (_, n) => (
            <path
              key={n}
              transform={`rotate(${n * 30} 16 14)`}
              stroke={kind === 'pointSource' ? gold : rgb[Math.floor(n / 4)]}
              d="M16 2v5"
            />
          ))}
          <circle
            cx="16"
            cy="14"
            r="3"
            fill={kind === 'pointSource' ? gold : 'currentColor'}
            stroke="none"
          />
        </>
      )
      break
    case 'beam':
    case 'whiteBeam':
      shape = (
        <>
          {[6, 14, 22].map((y, n) => (
            <path
              key={y}
              stroke={kind === 'beam' ? gold : rgb[n]}
              transform={`translate(0 ${y})`}
              d="M4 0h23m-4-3 4 3-4 3"
            />
          ))}
        </>
      )
      break
    case 'convexLens':
    case 'concaveLens':
      shape = (
        <path
          stroke={cyan}
          fill={cyan}
          fillOpacity=".17"
          d={
            kind === 'convexLens'
              ? 'M16 2Q3 14 16 26Q29 14 16 2Z'
              : 'M9 2H23Q15 14 23 26H9Q17 14 9 2Z'
          }
        />
      )
      break
    case 'circleGlass':
    case 'circleBlocker':
      shape = (
        <circle
          cx="16"
          cy="14"
          r="11"
          stroke={kind === 'circleGlass' ? cyan : 'currentColor'}
          fill={kind === 'circleGlass' ? cyan : 'currentColor'}
          fillOpacity={kind === 'circleGlass' ? '.17' : '.65'}
        />
      )
      break
    case 'prism':
      shape = <path stroke={cyan} fill={cyan} fillOpacity=".17" d="M16 3 29 25H3Z" />
      break
    case 'slab':
      shape = <path stroke={cyan} fill={cyan} fillOpacity=".17" d="M13 3H25L19 25H7Z" />
      break
    case 'transmissionGrating':
      shape = (
        <g>
          <path stroke={lavender} strokeDasharray="2 3" d="M13 3v22M17 3v22" />
          <path stroke={gold} d="M2 14h28M17 14 28 5M17 14l11 9" />
        </g>
      )
      break
    case 'mirror':
      shape = (
        <g stroke={cyan}>
          <path d="M6 21 25 2M7 25l4-1M12 20l4-1M17 15l4-1M22 10l4-1" />
        </g>
      )
      break
    case 'splitter':
      shape = (
        <>
          <path stroke={cyan} strokeWidth="2.5" d="M6 24 26 4" />
          <path stroke={gold} d="M2 14h14V2m-3 3 3-3 3 3M16 14h14m-3-3 3 3-3 3" />
        </>
      )
      break
    case 'convexMirror':
    case 'concaveMirror':
    case 'concaveGrating':
      shape = (
        <g
          stroke={kind === 'concaveGrating' ? lavender : cyan}
          transform={kind === 'convexMirror' ? 'translate(32) scale(-1 1)' : ''}
        >
          <path d="M11 2Q29 14 11 26" strokeWidth="2.3" />
          {kind === 'concaveGrating' ? (
            <path d="M6 3Q24 14 6 25" strokeDasharray="2 4" />
          ) : (
            <path d="M17 4l3-1m1 6 3-1m-1 6h3m-5 5 3 1m-7 4 3 1" />
          )}
        </g>
      )
      break
    case 'screen':
      shape = <path d="M9 3h14M16 3v22M9 25h14" strokeWidth="2.5" />
      break
    case 'aperture':
      shape = (
        <>
          <path d="M16 3v6m0 10v6" strokeWidth="4" />
          <path d="M4 14h24m-3-3 3 3-3 3" stroke={gold} />
        </>
      )
      break
    case 'grating':
      shape = <path stroke={lavender} d="M5 5v18M10 5v18M15 5v18M20 5v18M25 5v18" />
      break
    case 'charge':
    case 'verticalWire':
      shape = (
        <g stroke={kind === 'charge' ? '#ff6675' : green}>
          <circle cx="16" cy="14" r="10" />
          {kind === 'charge' ? <path d="M11 14h10m-5-5v10" /> : <circle cx="16" cy="14" r="2" />}
        </g>
      )
      break
    case 'plate':
    case 'wire':
      shape = (
        <path
          stroke={kind === 'plate' ? cyan : green}
          d={kind === 'plate' ? 'M10 4h12v20H10ZM13 9h6m-3-3v6m-3 7h6' : 'M6 23 25 4m-7 0h7v7'}
        />
      )
      break
    case 'mass':
      shape = (
        <g>
          <circle cx="12" cy="16" r="7" stroke={gold} fill={gold} fillOpacity=".24" />
          <path stroke={cyan} d="M12 16 27 5m-6 0h6v6" />
        </g>
      )
      break
    default:
      shape = (
        <g stroke={green}>
          <ellipse cx="16" cy="14" rx="12" ry={kind === 'verticalLoop' ? 4 : 10} />
          <path d="m14 1 4 3-4 3" />
        </g>
      )
  }
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 32 28"
      className="glyph"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {shape}
    </svg>
  )
}
