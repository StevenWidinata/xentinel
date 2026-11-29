import type { ReactNode } from 'react'
import type { PreviewKind } from '../data/games'
import './GamePreview.css'

const INK = '#0b2034'
const MID = '#5a7d99'
const SOFT = '#c4dcec'
const RED = '#d42b34'
const BLUE = '#1c6fb0'

const range = (n: number) => Array.from({ length: n }, (_, i) => i)

/** A tiny still of how each game plays, frozen into a slab of ice */
const PREVIEWS: Record<PreviewKind, ReactNode> = {
  flash: (
    <>
      <text x="16" y="66" className="gp-t" fontSize="14" fill={SOFT}>8</text>
      <text x="32" y="66" className="gp-t" fontSize="18" fill={MID}>12</text>
      <text x="100" y="72" className="gp-t gp-b" fontSize="40" fill={INK} textAnchor="middle">+17</text>
      {range(6).map((i) => (
        <circle key={i} cx={58 + i * 9} cy={94} r="2.5" fill={i < 3 ? INK : SOFT} />
      ))}
    </>
  ),
  echo: (
    <>
      {[10, 18, 26, 14, 30, 22, 12, 24, 16, 8, 20, 12].map((h, i) => (
        <rect key={i} x={30 + i * 9} y={42 - h / 2} width="4" height={h} rx="2" fill={i === 4 ? RED : MID} />
      ))}
      <text x="80" y="88" className="gp-t gp-b" fontSize="20" fill={INK} textAnchor="middle">√49 + 2³</text>
    </>
  ),
  cube: (
    <>
      <path d="M80 18 120 38 80 58 40 38Z" fill="#fff" stroke={INK} strokeWidth="1.5" />
      <path d="M40 38 80 58v42L40 80Z" fill={SOFT} stroke={INK} strokeWidth="1.5" />
      <path d="M120 38 80 58v42l40-20Z" fill="#9fc4de" stroke={INK} strokeWidth="1.5" />
      <text x="80" y="43" className="gp-t gp-b" fontSize="12" fill={RED} textAnchor="middle">9 4 7 8</text>
      <text x="61" y="67" className="gp-t" fontSize="10" fill={INK} textAnchor="middle">3 6</text>
      <text x="61" y="80" className="gp-t" fontSize="10" fill={INK} textAnchor="middle">2 5</text>
      <text x="99" y="67" className="gp-t" fontSize="10" fill={INK} textAnchor="middle">1 8</text>
      <text x="99" y="80" className="gp-t" fontSize="10" fill={INK} textAnchor="middle">4 6</text>
    </>
  ),
  cipher: (
    <>
      <text x="110" y="40" className="gp-t gp-b gp-wide" fontSize="22" fill={INK} textAnchor="end">AB</text>
      <text x="110" y="66" className="gp-t gp-b gp-wide" fontSize="22" fill={INK} textAnchor="end">+ BA</text>
      <path d="M52 74h60" stroke={INK} strokeWidth="2" />
      <text x="110" y="98" className="gp-t gp-b gp-wide" fontSize="22" fill={RED} textAnchor="end">CC</text>
    </>
  ),
  target: (
    <>
      <text x="80" y="46" className="gp-t gp-b" fontSize="30" fill={RED} textAnchor="middle">724</text>
      {[25, 50, 75, 100, 3, 6].map((n, i) => (
        <g key={i} transform={`translate(${14 + i * 23} 64)`}>
          <rect width="20" height="22" rx="4" fill="#fff" stroke={SOFT} />
          <text x="10" y="15" className="gp-t gp-b" fontSize={n > 99 ? 7.5 : 9.5} fill={INK} textAnchor="middle">{n}</text>
        </g>
      ))}
    </>
  ),
  flicker: (
    <>
      {[47, 18, 63, 92, 35, 71, 26, 58, 84, 13, 69, 40].map((n, i) => (
        <text
          key={i}
          x={34 + (i % 4) * 31}
          y={38 + Math.floor(i / 4) * 26}
          className="gp-t gp-b"
          fontSize="15"
          fill={INK}
          opacity={i % 3 === 1 ? 0.22 : 1}
          textAnchor="middle"
        >
          {n}
        </text>
      ))}
    </>
  ),
  lattice: (
    <>
      {range(9).map((i) => (
        <rect key={i} x={38 + (i % 3) * 24} y={16 + Math.floor(i / 3) * 24} width="22" height="22" rx="3" fill="#fff" stroke={SOFT} />
      ))}
      {[
        [0, '8'],
        [4, '5'],
        [6, '2'],
      ].map(([i, d]) => (
        <text key={i} x={49 + (Number(i) % 3) * 24} y={32 + Math.floor(Number(i) / 3) * 24} className="gp-t gp-b" fontSize="13" fill={INK} textAnchor="middle">
          {d}
        </text>
      ))}
      {['15', '12', '18'].map((s, i) => (
        <text key={s} x="122" y={32 + i * 24} className="gp-t" fontSize="11" fill={MID}>{s}</text>
      ))}
      {['13', '19', '13'].map((s, i) => (
        <text key={i} x={49 + i * 24} y="102" className="gp-t" fontSize="11" fill={i === 1 ? RED : MID} textAnchor="middle">{s}</text>
      ))}
    </>
  ),
  cards: (
    <>
      {[-24, -10, 4].map((r, i) => (
        <rect key={i} x="62" y="22" width="40" height="58" rx="5" fill="#fff" stroke={MID} transform={`rotate(${r} 82 96)`} />
      ))}
      <g transform="rotate(18 82 96)">
        <rect x="62" y="22" width="40" height="58" rx="5" fill="#fff" stroke={INK} strokeWidth="1.5" />
        <text x="68" y="38" className="gp-t gp-b" fontSize="13" fill={RED}>7</text>
        <path d="M82 46l7 9-7 9-7-9Z" fill={RED} />
      </g>
    </>
  ),
  net: (
    <>
      {[
        [62, 14],
        [38, 38],
        [62, 38],
        [86, 38],
        [62, 62],
        [62, 86],
      ].map(([x, y], i) => (
        <rect key={i} x={x} y={y} width="22" height="22" fill={i === 2 ? '#fff' : '#f4f9fc'} stroke={INK} strokeWidth="1.2" />
      ))}
      <circle cx="73" cy="25" r="5" fill="none" stroke={INK} strokeWidth="1.6" />
      <path d="M43 55l6-11 6 11Z" fill={BLUE} />
      <path d="M68 44l10 10M78 44 68 54" stroke={RED} strokeWidth="2" />
      <rect x="92" y="44" width="10" height="10" fill={INK} />
      <path d="M73 67v12M67 73h12" stroke={MID} strokeWidth="2" />
    </>
  ),
  stars: (
    <>
      <path d="M30 70 56 40 84 52 110 26 132 60 100 84Z" fill="none" stroke={SOFT} strokeWidth="1.2" />
      {[
        [30, 70, BLUE],
        [56, 40, RED],
        [84, 52, INK],
        [110, 26, BLUE],
        [132, 60, RED],
        [100, 84, INK],
      ].map(([x, y, c], i) => (
        <circle key={i} cx={x as number} cy={y as number} r={i === 1 ? 6 : 4} fill={c as string} />
      ))}
      <text x="30" y="100" className="gp-t" fontSize="10" fill={MID}>1 2 3 4 5 6</text>
    </>
  ),
  scene: (
    <>
      <rect x="22" y="16" width="116" height="80" rx="4" fill="#fff" stroke={INK} strokeWidth="1.2" />
      <path d="M22 68h116v24a4 4 0 0 1-4 4H26a4 4 0 0 1-4-4Z" fill="#9fc4de" />
      <circle cx="112" cy="36" r="8" fill="#f2a43a" />
      <path d="M38 68l14-22 10 8 10 14Z" fill={SOFT} stroke={INK} strokeWidth="1" />
      <path d="M86 70h26l-4 7H90Z" fill={RED} />
      <path d="M99 70V56l9 12" fill="none" stroke={INK} strokeWidth="1.2" />
    </>
  ),
  blocks: (
    <>
      {range(48).map((i) => {
        const filled = [3, 9, 10, 17, 22, 28, 29, 35, 41].includes(i)
        return (
          <rect
            key={i}
            x={28 + (i % 8) * 13}
            y={18 + Math.floor(i / 8) * 13}
            width="11"
            height="11"
            rx="2"
            fill={filled ? BLUE : '#fff'}
            stroke={i === 44 ? RED : SOFT}
            strokeWidth={i === 44 ? 1.8 : 1}
          />
        )
      })}
    </>
  ),
  gems: (
    <>
      {range(20).map((i) => (
        <rect key={i} x={30 + (i % 5) * 20} y={16 + Math.floor(i / 5) * 20} width="20" height="20" fill="none" stroke={SOFT} />
      ))}
      {[
        [1, 0, '4', BLUE],
        [3, 1, '9', RED],
        [0, 2, '2', INK],
        [4, 3, '7', BLUE],
        [2, 3, '5', INK],
      ].map(([cx, cy, n, c], i) => {
        const x = 40 + Number(cx) * 20
        const y = 26 + Number(cy) * 20
        return (
          <g key={i}>
            <path d={`M${x} ${y - 9}l8 9-8 9-8-9Z`} fill={c as string} />
            <text x={x} y={y + 3.5} className="gp-t gp-b" fontSize="9" fill="#fff" textAnchor="middle">{n}</text>
          </g>
        )
      })}
    </>
  ),
  dossier: (
    <>
      <path d="M40 12h66l14 14v76H40Z" fill="#fff" stroke={INK} strokeWidth="1.2" />
      <path d="M106 12v14h14" fill="none" stroke={INK} strokeWidth="1.2" />
      {[
        ['Bay 4', '18:40'],
        ['Rina', '0812'],
        ['Hull', 'B-17'],
        ['Kai', '0857'],
      ].map(([a, b], i) => (
        <g key={i}>
          <text x="48" y={40 + i * 16} className="gp-t" fontSize="9.5" fill={INK}>{a}</text>
          <text x="112" y={40 + i * 16} className="gp-t" fontSize="9.5" fill={i === 1 ? RED : MID} textAnchor="end">{b}</text>
          <path d={`M48 ${44 + i * 16}h64`} stroke={SOFT} />
        </g>
      ))}
    </>
  ),
  siege: (
    <>
      {[
        [40, '11', INK],
        [80, '9', RED],
        [120, '8', INK],
      ].map(([x, n, c], i) => (
        <g key={i}>
          <path
            d={`M${x} 26l5.3 10.7 11.8 1.7-8.5 8.3 2 11.8L${x} 53l-10.6 5.5 2-11.8-8.5-8.3 11.8-1.7Z`}
            fill={i === 1 ? '#fff' : (c as string)}
            stroke={c as string}
            strokeWidth="1.6"
          />
          <text x={x as number} y="88" className="gp-t gp-b" fontSize="18" fill={c as string} textAnchor="middle">{n}</text>
        </g>
      ))}
    </>
  ),
  vault: (
    <>
      <circle cx="80" cy="56" r="40" fill="#fff" stroke={INK} strokeWidth="1.5" />
      <circle cx="80" cy="56" r="28" fill={SOFT} stroke={INK} strokeWidth="1.2" />
      {range(24).map((i) => {
        const a = (i / 24) * Math.PI * 2
        const r1 = i % 6 === 0 ? 32 : 35
        return (
          <path
            key={i}
            d={`M${80 + Math.cos(a) * r1} ${56 + Math.sin(a) * r1}L${80 + Math.cos(a) * 38} ${56 + Math.sin(a) * 38}`}
            stroke={i === 18 ? RED : INK}
            strokeWidth={i === 18 ? 2.5 : 1}
          />
        )
      })}
      <path d="M80 56 96 40" stroke={INK} strokeWidth="5" strokeLinecap="round" />
      <circle cx="80" cy="56" r="6" fill={INK} />
    </>
  ),
  board: (
    <>
      {range(28).map((i) => (
        <rect key={i} x={24 + (i % 7) * 16} y={24 + Math.floor(i / 7) * 16} width="16" height="16" fill={(i + Math.floor(i / 7)) % 2 ? '#fff' : SOFT} />
      ))}
      {[0, 1, 3].map((r) => (
        <circle key={r} cx="32" cy={32 + r * 16} r="5" fill={INK} />
      ))}
      <circle cx="64" cy="48" r="5" fill={INK} />
      {[0, 2, 3].map((r) => (
        <circle key={r} cx="128" cy={32 + r * 16} r="5" fill={RED} />
      ))}
      <circle cx="96" cy="64" r="5" fill={RED} />
      <rect x="24" y="24" width="112" height="64" fill="none" stroke={INK} strokeWidth="1.2" />
    </>
  ),
  views: (
    <>
      {[20, 64, 108].map((x, i) => (
        <g key={i}>
          <rect x={x} y="22" width="34" height="34" fill="#fff" stroke={SOFT} />
          <path
            d={
              i === 0
                ? `M${x + 6} ${50}h22v-11h-11v-11h-11Z`
                : i === 1
                  ? `M${x + 6} ${50}h22v-22h-11v11h-11Z`
                  : `M${x + 6} ${50}h22v-11h-22Z`
            }
            fill={i === 1 ? RED : INK}
          />
        </g>
      ))}
      {[0, 1, 2].map((i) => (
        <path key={i} d={`M${21 + i * 44} 66h32`} stroke={i === 1 ? RED : SOFT} strokeWidth="2" strokeLinecap="round" />
      ))}
    </>
  ),
  shards: (
    <>
      <rect x="22" y="20" width="64" height="64" fill="none" stroke={INK} strokeWidth="1.5" strokeDasharray="4 3" />
      <path d="M22 20h40L22 60Z" fill="#9fc4de" stroke={INK} />
      <path d="M62 20h24v30L50 32Z" fill={SOFT} stroke={INK} />
      <path d="M22 60 50 32l36 18v34H22Z" fill="#fff" stroke={INK} />
      <path d="M108 30l28 10-10 30-26-8Z" fill="#fff" stroke={RED} strokeWidth="1.8" transform="rotate(14 120 50)" />
    </>
  ),
  maze: (
    <>
      {range(36).map((i) => (
        <circle key={i} cx={36 + (i % 6) * 18} cy={20 + Math.floor(i / 6) * 15} r="1.2" fill={SOFT} />
      ))}
      <path d="M54 20v30M90 35h36M72 65v30" stroke={RED} strokeWidth="3" strokeLinecap="round" />
      <path d="M36 95v-15h18v-15h18" fill="none" stroke={MID} strokeWidth="1.5" strokeDasharray="2 3" />
      <circle cx="72" cy="65" r="5" fill={INK} />
      <path d="M118 16h14v14" fill="none" stroke={INK} strokeWidth="2" />
    </>
  ),
  quiz: (
    <>
      {['A', 'B', 'C', 'D'].map((l, i) => {
        const x = 26 + (i % 2) * 56
        const y = 24 + Math.floor(i / 2) * 36
        const on = l === 'B'
        return (
          <g key={l}>
            <rect x={x} y={y} width="52" height="28" rx="6" fill={on ? RED : '#fff'} stroke={on ? RED : SOFT} />
            <text x={x + 12} y={y + 18} className="gp-t gp-b" fontSize="12" fill={on ? '#fff' : INK}>{l}</text>
            <path d={`M${x + 24} ${y + 14}h${on ? 18 : 14}`} stroke={on ? '#fff' : SOFT} strokeWidth="3" strokeLinecap="round" />
          </g>
        )
      })}
    </>
  ),
  swim: (
    <>
      <text x="80" y="56" className="gp-t gp-b" fontSize="34" fill={INK} textAnchor="middle">312</text>
      <text x="80" y="72" className="gp-t" fontSize="11" fill={MID} textAnchor="middle">/ 500</text>
      <rect x="24" y="84" width="112" height="6" rx="3" fill={SOFT} />
      <rect x="24" y="84" width="70" height="6" rx="3" fill={BLUE} />
      {[1, 2, 3, 4, 5].map((c) => (
        <path key={c} d={`M${24 + c * 18.7} 80v14`} stroke={c === 4 ? RED : INK} strokeWidth="1.2" />
      ))}
    </>
  ),
}

export function GamePreview({ kind, className }: { kind: PreviewKind; className?: string }) {
  return (
    <svg className={`gp ${className ?? ''}`} viewBox="0 0 160 112" aria-hidden="true" focusable="false">
      {PREVIEWS[kind]}
    </svg>
  )
}
