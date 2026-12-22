import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { useT } from '../../i18n'
import { nearest, useNarrow, type Shards } from './hooks'
import { TURNS, fits, heightOf, turned, widthOf, type Deal, type Place, type Places, type Shape, type Turn } from './logic'
import './ShardRush.css'

/*
  The Shard Rush board: a dark hole in the ice, and beside it the six slabs that broke out
  of it. When the hole is full the seams between the slabs freeze over into one sheet.

  Everything is drawn in one picture, a unit to a square of the frame, so a shard can be
  carried from beside the frame straight into it. Loose shards lie smaller, all at one scale.

  A shard drags with a finger or the mouse, and a tap turns it. The shard touched last is in
  hand: tapping a free square lays it there, for anyone who can't drag. By keyboard each
  shard is a button: Space turns it, Enter or an arrow key picks it up, arrows carry it,
  Enter lays it down and Backspace puts it back beside the frame.
*/

interface Layout {
  width: number
  height: number
  /** Where the frame's own top left is */
  x: number
  y: number
  /** The size of loose shards against those in the frame */
  scale: number
  /** The middle of each shard's spot beside the frame, and the spot's size */
  spots: { x: number; y: number }[]
  spotW: number
  spotH: number
}

const EDGE = 0.2

function layoutOf(deal: Deal, narrow: boolean): Layout {
  const { rows, cols } = deal
  const longest = Math.max(...deal.shards.map((s) => Math.max(heightOf(s), widthOf(s))))
  const width = narrow ? cols + 2 : 0
  const spotW = narrow ? width / 3 : rows / 2
  const spotH = narrow ? 1.9 : rows / 2
  const x = narrow ? 1 : EDGE
  const left = narrow ? 0 : cols + 1
  const top = narrow ? rows + 0.7 : EDGE
  return {
    width: narrow ? width : left + spotW * 3,
    height: narrow ? top + spotH * 2 : rows + EDGE * 2,
    x,
    y: EDGE,
    scale: Math.min(0.62, (Math.min(spotW, spotH) - 0.25) / longest),
    spots: deal.shards.map((_, i) => ({ x: left + spotW * ((i % 3) + 0.5), y: top + spotH * (Math.floor(i / 3) + 0.5) })),
    spotW,
    spotH,
  }
}

/** Every edge between a shape and what is not it */
function outline(shape: Shape): string {
  const has = new Set(shape.map(String))
  return shape
    .map(([r, c]) =>
      [
        has.has(`${r - 1},${c}`) ? '' : `M${c} ${r}h1`,
        has.has(`${r + 1},${c}`) ? '' : `M${c} ${r + 1}h1`,
        has.has(`${r},${c - 1}`) ? '' : `M${c} ${r}v1`,
        has.has(`${r},${c + 1}`) ? '' : `M${c + 1} ${r}v1`,
      ].join(''),
    )
    .join('')
}

/** The upper edges only, which catch the light: one line along each run */
function lit(shape: Shape): string {
  const has = new Set(shape.map(String))
  const open = (r: number, c: number) => has.has(`${r},${c}`) && !has.has(`${r - 1},${c}`)
  return shape
    .map(([r, c]) => {
      if (!open(r, c) || open(r, c - 1)) return ''
      let run = 1
      while (open(r, c + run)) run++
      return `M${c + 0.14} ${r + 0.14}h${run - 0.28}`
    })
    .join('')
}

function Slab({ shape, tone }: { shape: Shape; tone: number }) {
  return (
    <g data-tone={tone} className="sr-slab">
      <path className="sr-ice" d={shape.map(([r, c]) => `M${c} ${r}h1v1h-1Z`).join('')} />
      <path className="sr-lit" d={lit(shape)} />
      <path className="sr-seam" d={outline(shape)} />
    </g>
  )
}

const MOVES: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }

/** A shard being dragged: where its top left is, in frame squares, and the pointer that has it */
interface Drag {
  shard: number
  pointer: number
  /** Where on the shard it is held */
  grabR: number
  grabC: number
  r: number
  c: number
  startX: number
  startY: number
  moved: boolean
}

/**
 * The water with the frame and the shards. full freezes the sheet over. shown is a filled
 * frame to show in place of the player's own, under its caption: one way to fill it, or
 * the winner's in a room
 */
export function ShardSea({ deal, shards, live, full, shown, caption, hidden }: { deal: Deal; shards: Shards; live: boolean; full?: boolean; shown?: Places; caption?: string; hidden?: boolean }) {
  const t = useT()
  const narrow = useNarrow()
  const L = layoutOf(deal, narrow)
  const svg = useRef<SVGSVGElement>(null)
  // A finger on a shard drags it, never the page. touch-action is not honoured on shapes
  // inside a drawing, so the touch itself is stopped; anywhere else on the board still scrolls
  const board = useCallback((el: SVGSVGElement | null) => {
    svg.current = el
    if (!el) return
    const hold = (e: TouchEvent) => {
      if ((e.target as Element).closest('.sr-shard[role="button"]')) e.preventDefault()
    }
    el.addEventListener('touchstart', hold, { passive: false })
    return () => {
      el.removeEventListener('touchstart', hold)
      svg.current = null
    }
  }, [])
  const [drag, setDrag] = useState<Drag | null>(null)
  const [hand, setHand] = useState<number | null>(null)
  // Carried by keyboard
  const [carry, setCarry] = useState<{ shard: number; place: Place } | null>(null)
  const [said, setSaid] = useState('')
  const { places, turns } = shards

  // The moves in flight end with the round, or with a pause
  const flying = live && !hidden ? drag : null
  const carried = live && !hidden ? carry : null

  /** A point on the screen as frame squares */
  const spot = (x: number, y: number) => {
    const m = svg.current?.getScreenCTM()
    if (!m) return { r: 0, c: 0 }
    const p = new DOMPoint(x, y).matrixTransform(m.inverse())
    return { r: p.y - L.y, c: p.x - L.x }
  }

  const shapeOf = (i: number, turn: Turn = turns[i]) => turned(deal.shards[i], turn)

  /** Where a shard is drawn, in frame squares, and how large */
  const seat = (i: number) => {
    const p = places[i]
    if (p) return { r: p.r, c: p.c, k: 1 }
    const s = shapeOf(i)
    return { r: L.spots[i].y - L.y - (heightOf(s) * L.scale) / 2, c: L.spots[i].x - L.x - (widthOf(s) * L.scale) / 2, k: L.scale }
  }

  const landing = (d: Drag) => nearest(deal, places, d.shard, turns[d.shard], d.r, d.c, 0.9)

  const down = (e: ReactPointerEvent, i: number) => {
    if (!live || flying || e.button !== 0) return
    const p = spot(e.clientX, e.clientY)
    const s = seat(i)
    const shape = shapeOf(i)
    const within = (v: number, max: number) => Math.min(max, Math.max(0, v))
    // A finger hides what is under it, so a dragged shard rides a little above
    const lift = e.pointerType === 'touch' ? 0.7 : 0
    const grabR = within((p.r - s.r) / s.k, heightOf(shape)) + lift
    const grabC = within((p.c - s.c) / s.k, widthOf(shape))
    setHand(i)
    setCarry(null)
    setDrag({ shard: i, pointer: e.pointerId, grabR, grabC, r: p.r - grabR, c: p.c - grabC, startX: e.clientX, startY: e.clientY, moved: false })
  }

  // While a shard is held the whole window follows the pointer, so it can't be dropped by leaving the board
  const follow = useRef<{ move: (e: PointerEvent) => void; up: (e: PointerEvent) => void; cancel: () => void } | null>(null)
  useEffect(() => {
    follow.current = {
      move: (e) => {
        if (!flying || e.pointerId !== flying.pointer) return
        const moved = flying.moved || Math.hypot(e.clientX - flying.startX, e.clientY - flying.startY) > 6
        const p = spot(e.clientX, e.clientY)
        setDrag({ ...flying, moved, r: p.r - flying.grabR, c: p.c - flying.grabC })
      },
      up: (e) => {
        if (!flying || e.pointerId !== flying.pointer) return
        setDrag(null)
        const i = flying.shard
        if (!flying.moved) return shards.turn(i)
        const p = spot(e.clientX, e.clientY)
        const at = { ...flying, r: p.r - flying.grabR, c: p.c - flying.grabC }
        const to = landing(at)
        const shape = shapeOf(i)
        const midR = at.r + heightOf(shape) / 2
        const midC = at.c + widthOf(shape) / 2
        const over = midR > 0 && midR < deal.rows && midC > 0 && midC < deal.cols
        // Let go over other shards it stays where it was; let go away from the frame it comes out
        if (to) shards.lay(i, to)
        else if (!over && places[i]) shards.lay(i, null)
      },
      cancel: () => setDrag(null),
    }
  })
  const held = drag !== null
  useEffect(() => {
    if (!held) return
    const move = (e: PointerEvent) => follow.current?.move(e)
    const up = (e: PointerEvent) => follow.current?.up(e)
    const cancel = () => follow.current?.cancel()
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
    }
  }, [held])

  /** Keeps a carried shard inside the frame */
  const inside = (i: number, p: Place): Place => {
    const s = shapeOf(i, p.turn)
    return { turn: p.turn, r: Math.max(0, Math.min(deal.rows - heightOf(s), p.r)), c: Math.max(0, Math.min(deal.cols - widthOf(s), p.c)) }
  }
  const where = (p: Place) => t('shards.at', { r: p.r + 1, c: p.c + 1 })
  const carryTo = (i: number, p: Place) => {
    const to = inside(i, p)
    setCarry({ shard: i, place: to })
    setSaid(`${where(to)}. ${fits(deal, places, i, to) ? t('shards.fits') : t('shards.blocked')}`)
  }

  const key = (e: KeyboardEvent, i: number) => {
    if (!live || e.metaKey || e.ctrlKey || e.altKey) return
    const mine = carried?.shard === i ? carried.place : null
    const from: Place = mine ?? places[i] ?? { turn: turns[i], r: 0, c: 0 }
    const step = MOVES[e.key]
    if (step) carryTo(i, mine || places[i] ? { ...from, r: from.r + step[0], c: from.c + step[1] } : from)
    else if (e.key === ' ') {
      if (e.repeat) return e.preventDefault()
      if (mine) carryTo(i, { ...from, turn: ((from.turn + 1) % 4) as Turn })
      else {
        shards.turn(i)
        setSaid(t('shards.turned'))
      }
    } else if (e.key === 'Enter') {
      if (e.repeat) return e.preventDefault()
      if (!mine) carryTo(i, from)
      else if (fits(deal, places, i, mine)) {
        shards.lay(i, mine)
        setCarry(null)
        setSaid(t('shards.laid', { at: where(mine) }))
      } else setSaid(t('shards.blocked'))
    } else if (e.key === 'Backspace' || e.key === 'Delete') {
      if (!mine && places[i]) shards.lay(i, null)
      setCarry(null)
      setSaid(t('shards.out'))
    } else return
    e.preventDefault()
    setHand(i)
  }

  if (hidden)
    return (
      <div className="sr-sea">
        <p className="sr-hidden">{t('shards.hidden')}</p>
      </div>
    )

  /** A shard in words: which columns its squares fill, row by row */
  const label = (i: number) => {
    const s = shapeOf(i)
    const rows = Array.from({ length: heightOf(s) }, (_, r) => s.filter((q) => q[0] === r).map((q) => q[1] + 1).join(', '))
    const p = places[i]
    return t('shards.shard', { n: i + 1, shape: rows.map((list, r) => t('shards.row', { r: r + 1, list })).join('; '), where: p ? where(p) : t('shards.beside') })
  }

  const airborne = flying?.moved ? flying : null
  const target = airborne ? landing(airborne) : null
  // With no loose shards left to lie beside it, the frame moves to the middle
  const origin = full || shown ? { x: (L.width - deal.cols) / 2, y: (L.height - deal.rows) / 2 } : L

  return (
    <div className="sr-sea" data-full={full || undefined}>
      <svg ref={board} className="sr-svg" viewBox={`0 0 ${L.width} ${L.height}`} role="group" aria-label={t(shown ? 'shards.boardSolved' : 'shards.board', { rows: deal.rows, cols: deal.cols })} data-rows={deal.rows} data-cols={deal.cols}>
        <g className="sr-world" style={{ transform: `translate(${origin.x}px, ${origin.y}px)` }}>
          <rect className="sr-frame" x="-0.08" y="-0.08" width={deal.cols + 0.16} height={deal.rows + 0.16} rx="0.12" />
          {Array.from({ length: deal.rows * deal.cols }, (_, cell) => (
            <rect
              key={cell}
              className="sr-hole"
              data-cell={cell}
              x={(cell % deal.cols) + 0.04}
              y={Math.floor(cell / deal.cols) + 0.04}
              width="0.92"
              height="0.92"
              rx="0.08"
              onClick={live && hand !== null ? () => shards.layOver(hand, cell) : undefined}
            />
          ))}

          {deal.shards.map((shard, i) => {
            const p = shown?.[i]
            if (p) {
              return (
                <g key={i} style={{ transform: `translate(${p.c}px, ${p.r}px)` }}>
                  <Slab shape={turned(shard, p.turn)} tone={i} />
                </g>
              )
            }
            const s = seat(i)
            const shape = shapeOf(i)
            const away = airborne?.shard === i || carried?.shard === i
            return (
              <g
                key={i}
                className="sr-shard"
                role={live ? 'button' : 'img'}
                tabIndex={live ? 0 : undefined}
                aria-label={label(i)}
                data-shard={i}
                data-squares={shape.map(String).join(' ')}
                data-in={places[i] ? `${places[i].r},${places[i].c}` : ''}
                data-hand={(live && hand === i) || undefined}
                data-away={away || undefined}
                style={{ transform: `translate(${s.c}px, ${s.r}px) scale(${s.k})` }}
                onPointerDown={(e) => down(e, i)}
                onKeyDown={(e) => key(e, i)}
                onBlur={() => setCarry((c) => (c?.shard === i ? null : c))}
              >
                {/* A loose shard is small, so its whole spot takes the touch */}
                {!places[i] && live && (
                  <rect
                    className="sr-grip"
                    x={widthOf(shape) / 2 - L.spotW / L.scale / 2}
                    y={heightOf(shape) / 2 - L.spotH / L.scale / 2}
                    width={L.spotW / L.scale}
                    height={L.spotH / L.scale}
                  />
                )}
                <g key={turns[i]} className="sr-turn" data-turned={TURNS.indexOf(turns[i]) > 0 || undefined}>
                  <Slab shape={shape} tone={i} />
                  <path className="sr-ring" d={outline(shape)} />
                </g>
              </g>
            )
          })}

          {target && airborne && (
            <path className="sr-target" d={outline(shapeOf(airborne.shard))} transform={`translate(${target.c} ${target.r})`} />
          )}
          {airborne && (
            <g className="sr-flying" transform={`translate(${airborne.c} ${airborne.r})`}>
              <Slab shape={shapeOf(airborne.shard)} tone={airborne.shard} />
            </g>
          )}
          {carried && (
            <g className="sr-carried" data-fits={fits(deal, places, carried.shard, carried.place) || undefined} transform={`translate(${carried.place.c} ${carried.place.r})`}>
              <Slab shape={shapeOf(carried.shard, carried.place.turn)} tone={carried.shard} />
              <path className="sr-carried-ring" d={outline(shapeOf(carried.shard, carried.place.turn))} />
            </g>
          )}
        </g>
      </svg>
      {shown && <p className="sr-caption">{caption}</p>}
      <p className="visually-hidden" aria-live="polite">
        {said}
      </p>
    </div>
  )
}

/** The panel while filling: how it's done, then how far along, with Take out all and the clock */
export function ShardBar({ shards, clock }: { shards: Shards; clock: ReactNode }) {
  const t = useT()
  const n = shards.places.filter(Boolean).length
  return (
    <div className="sr-bar">
      <p className="sr-hint">{n ? t('shards.count', { n }) : t('shards.hint')}</p>
      <div className="sr-bar-end">
        <button type="button" className="btn btn-quiet" disabled={!n} onClick={shards.clear}>
          {t('shards.clear')}
        </button>
        {clock}
      </div>
    </div>
  )
}
