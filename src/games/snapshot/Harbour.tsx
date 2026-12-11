import type { ReactNode } from 'react'
import { dice } from '../buzz-rush/tools'
import type { Colour, Scene, Thing } from './logic'
import { PAINT } from './paint'

/*
  The harbour, drawn from a dealt scene. Everything sits in fixed places so the same deal
  draws the same picture on every phone: the harbour office with its clock and a line of
  flags on the ice quay at the left, penguins along the quay's edge, crates stacked by the
  office, boats out on the water left to right, buoys in front, a striped lighthouse on its
  rock at the right and gulls in the sky. The odd things each have their own spot. Small
  touches (which way a penguin looks, where a gull flies) come from the scene's own seed.

  The colours are the world's, the same in both themes. The picture is one image; its
  label lists everything in it, so a screen reader can study the same harbour.
*/

/** The number on a hull: dark on the light hulls, white on the dark ones */
const INK: Record<Colour, string> = { red: '#fff', yellow: '#13232b', green: '#fff', blue: '#fff', orange: '#13232b', white: '#13232b' }

const LINE = '#13232b'
const ICE = '#eef7fa'
const ICE_FACE = '#b9d9e3'

function Penguin({ x, flip }: { x: number; flip: boolean }) {
  // Feet on the quay at y 232
  return (
    <g transform={`translate(${x} 232) scale(${flip ? -1.3 : 1.3} 1.3)`}>
      <ellipse cx="0" cy="-12" rx="7.5" ry="12" fill="#1a2630" />
      <ellipse cx="1.5" cy="-10" rx="4.8" ry="8.5" fill="#fff" />
      <circle cx="2" cy="-19" r="1.2" fill="#fff" />
      <path d="M5.5 -18l4 1.4-4 1.2z" fill="#ef8a3a" />
      <path d="M-4 0h3.5M1 0h3.5" stroke="#ef8a3a" strokeWidth="1.6" strokeLinecap="round" />
    </g>
  )
}

function Boat({ cx, bob, hull, flag, number }: { cx: number; bob: number; hull: Colour; flag: Colour; number: number }) {
  const y = 280 + bob
  return (
    <g>
      <line x1={cx + 14} y1={y} x2={cx + 14} y2={y - 46} stroke={LINE} strokeWidth="2" />
      <path d={`M${cx + 14} ${y - 46}l24 7-24 7z`} fill={PAINT[flag]} stroke={LINE} strokeWidth="1" strokeLinejoin="round" />
      <rect x={cx - 22} y={y - 18} width="26" height="18" rx="2" fill="#f5f7f8" stroke={LINE} strokeWidth="1" />
      <rect x={cx - 17} y={y - 14} width="7" height="6" fill="#9fc4de" />
      <path d={`M${cx - 44} ${y}h88l-11 22h-66z`} fill={PAINT[hull]} stroke={LINE} strokeWidth="1.2" strokeLinejoin="round" />
      <text x={cx} y={y + 15.5} textAnchor="middle" fontSize="13" fontWeight="700" fill={INK[hull]} style={{ fontFamily: 'var(--font-display)' }}>
        {number}
      </text>
    </g>
  )
}

function Buoy({ x, colour }: { x: number; colour: Colour }) {
  return (
    <g transform={`translate(${x} 336) scale(1.5)`}>
      <path d="M-8 0q8-22 16 0z" fill={PAINT[colour]} stroke={LINE} strokeWidth="1" />
      <rect x="-6" y="-7" width="12" height="3" fill="#fff" />
      <path d="M-11 1q11 5 22 0" fill="none" stroke="#9fd0dc" strokeWidth="1.5" />
    </g>
  )
}

/** Each odd thing in its own spot */
const THING_ART: Record<Thing, ReactNode> = {
  lifebuoy: (
    <g transform="translate(103 186)">
      <circle r="9" fill="none" stroke="#f5f7f8" strokeWidth="5" />
      <circle r="9" fill="none" stroke="#d94b4b" strokeWidth="5" strokeDasharray="7 7.1" />
    </g>
  ),
  anchor: (
    <g transform="translate(36 241)" stroke={LINE} strokeWidth="2.2" fill="none" strokeLinecap="round">
      <circle cx="0" cy="-7" r="2.5" />
      <path d="M0 -4.5v14M-5 0h10M-8 4q8 9 16 0" />
    </g>
  ),
  net: (
    <g transform="translate(150 236)" stroke="#5c7f8c" strokeWidth="1" fill="none">
      <path d="M0 0h34l-4 16h-26z" />
      <path d="M8 0l2 16M17 0v16M26 0l-2 16M2 5h30M3 10h28" />
    </g>
  ),
  seal: (
    <g transform="translate(118 302)">
      <ellipse cx="0" cy="8" rx="26" ry="6" fill={ICE} stroke={ICE_FACE} />
      <path d="M-15 6q2-14 16-13 9 1 10 -6 4 1 3 7-3 9-14 12z" fill="#7d8a93" stroke={LINE} strokeWidth="1" />
      <circle cx="8" cy="-7" r="1" fill={LINE} />
    </g>
  ),
  barrel: (
    <g transform="translate(224 212)">
      <rect x="-8" y="0" width="16" height="18" rx="4" fill="#9a6a3c" stroke={LINE} strokeWidth="1" />
      <path d="M-8 5h16M-8 13h16" stroke={LINE} strokeWidth="1" />
    </g>
  ),
  kayak: (
    <g transform="translate(332 348)">
      <path d="M-30 0q30-9 60 0q-30 7-60 0z" fill="#ef8a3a" stroke={LINE} strokeWidth="1" />
      <path d="M-20 -10l40 14" stroke={LINE} strokeWidth="1.6" strokeLinecap="round" />
    </g>
  ),
  bicycle: (
    <g transform="translate(612 205)" stroke={LINE} strokeWidth="1.5" fill="none">
      <circle cx="-9" cy="0" r="6" />
      <circle cx="9" cy="0" r="6" />
      <path d="M-9 0l5-9h9l4 9M-4 -9l5 9h8M-6 -12h5" />
    </g>
  ),
  umbrella: (
    <g transform="translate(520 194)">
      <path d="M-16 0q16-16 32 0z" fill="#f2c94c" stroke={LINE} strokeWidth="1" />
      <path d="M0 0v20" stroke={LINE} strokeWidth="1.5" />
    </g>
  ),
}

/** Penguins along the quay, gulls over the water, crates by the office: where each goes */
const penguinX = (i: number, n: number) => 22 + (i + 0.5) * (178 / n)
const BUOY_X = [236, 430, 520, 604, 26]
const boatX = (i: number, n: number) => (n === 2 ? [340, 486][i] : n === 3 ? [292, 404, 516][i] : [276, 368, 460, 552][i])

export function Harbour({ scene, label }: { scene: Scene; label: string }) {
  const d = dice(scene.seed ^ 0x4a7b)
  const flips = Array.from({ length: scene.penguins }, () => d.chance(0.5))
  const gulls = Array.from({ length: scene.gulls }, (_, i) => ({ x: 170 + i * (300 / Math.max(1, scene.gulls)) + d.int(0, 30), y: d.int(22, 82), s: 0.8 + d.next() * 0.5 }))
  const bobs = scene.boats.map(() => d.int(-3, 3))
  const hour = ((scene.clock % 12) / 12) * 360
  const nb = scene.bunting.length

  return (
    <svg className="snap-harbour" viewBox="0 0 640 360" role="img" aria-label={label}>
      {/* Sky, far ice and the sea */}
      <rect width="640" height="214" fill="#d8eef3" />
      <path d="M0 196q80-18 160-4t170-6 160 2 150-8v34H0z" fill="#f1f9fb" />
      <rect y="206" width="640" height="154" fill="#1f6c7c" />
      <rect y="206" width="640" height="14" fill="#2f8696" />

      {gulls.map((g, i) => (
        <path key={i} d={`M${g.x - 8 * g.s} ${g.y}q${4 * g.s} ${-6 * g.s} ${8 * g.s} 0q${4 * g.s} ${-6 * g.s} ${8 * g.s} 0`} fill="none" stroke="#34444e" strokeWidth="1.8" strokeLinecap="round" />
      ))}

      {/* The lighthouse on its rock */}
      <path d="M500 214q10-16 40-18 60-4 100 4v34H496z" fill="#6c7b83" />
      <path d="M552 214l6-140h28l6 140z" fill="#f5f7f8" stroke={LINE} strokeWidth="1.2" />
      {[0, 2].map((k) => {
        const top = 74 + (k + 1) * 28
        const w0 = 28 + ((top - 74) / 140) * 12
        const w1 = 28 + ((top + 28 - 74) / 140) * 12
        return <path key={k} d={`M${572 - w0 / 2} ${top}h${w0}l${(w1 - w0) / 2} 28h${-w1}z`} fill={PAINT[scene.lighthouse]} />
      })}
      <rect x="556" y="56" width="32" height="18" fill="#f2c94c" stroke={LINE} strokeWidth="1.2" />
      <path d="M552 56l20-14 20 14z" fill="#34444e" />
      <rect x="566" y="190" width="12" height="24" rx="5" fill="#34444e" />

      {/* The ice quay */}
      <path d="M0 210h240l8 22H0z" fill={ICE} />
      <path d="M0 232h248l-6 26H0z" fill={ICE_FACE} />

      {/* The harbour office, its clock and its line of flags */}
      <rect x="18" y="120" width="100" height="92" fill="#8b5e3c" stroke={LINE} strokeWidth="1.2" />
      <path d="M10 122l58-30 58 30z" fill="#34444e" />
      <rect x="54" y="176" width="20" height="36" fill="#5a3b24" />
      <circle cx="68" cy="146" r="15" fill="#f5f7f8" stroke={LINE} strokeWidth="2" />
      {Array.from({ length: 12 }, (_, i) => (
        <circle key={i} cx={68 + 11.5 * Math.sin((i * Math.PI) / 6)} cy={146 - 11.5 * Math.cos((i * Math.PI) / 6)} r="0.9" fill={LINE} />
      ))}
      <line x1="68" y1="146" x2="68" y2="134" stroke={LINE} strokeWidth="1.5" strokeLinecap="round" />
      <line x1="68" y1="146" x2={68 + 7.5 * Math.sin((hour * Math.PI) / 180)} y2={146 - 7.5 * Math.cos((hour * Math.PI) / 180)} stroke={LINE} strokeWidth="2.6" strokeLinecap="round" />
      <line x1="226" y1="98" x2="226" y2="212" stroke="#34444e" strokeWidth="3" />
      <path d="M118 104q54 26 108 -4" fill="none" stroke="#34444e" strokeWidth="1.2" />
      {scene.bunting.map((c, i) => {
        // Along the line: t from 0 to 1, the quadratic's own point
        const t = (i + 1) / (nb + 1)
        const x = (1 - t) ** 2 * 118 + 2 * (1 - t) * t * 172 + t ** 2 * 226
        const y = (1 - t) ** 2 * 104 + 2 * (1 - t) * t * 130 + t ** 2 * 100
        return <path key={i} d={`M${x - 6} ${y}h12l-6 13z`} fill={PAINT[c]} stroke={LINE} strokeWidth="0.8" strokeLinejoin="round" />
      })}

      {/* Crates by the office, four to a row */}
      {Array.from({ length: scene.crates }, (_, i) => {
        const x = 128 + (i % 4) * 21
        const y = 194 - Math.floor(i / 4) * 18
        return (
          <g key={i}>
            <rect x={x} y={y} width="20" height="18" fill="#b07a45" stroke={LINE} strokeWidth="1" />
            <path d={`M${x} ${y}l20 18M${x + 20} ${y}l-20 18`} stroke="#7a522c" strokeWidth="1" />
          </g>
        )
      })}

      {scene.things.map((x) => (
        <g key={x}>{THING_ART[x]}</g>
      ))}

      {Array.from({ length: scene.penguins }, (_, i) => (
        <Penguin key={i} x={penguinX(i, scene.penguins)} flip={flips[i]} />
      ))}

      {scene.boats.map((b, i) => (
        <Boat key={i} cx={boatX(i, scene.boats.length)} bob={bobs[i]} {...b} />
      ))}

      {scene.buoys.map((c, i) => (
        <Buoy key={i} x={BUOY_X[i]} colour={c} />
      ))}
    </svg>
  )
}
