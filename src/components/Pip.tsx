import { useEffect, useId, useRef, useState } from 'react'
import { useReducedMotion } from '../hooks/usePreferences'
import './Pip.css'

export type PipPose = 'stand' | 'wave' | 'think' | 'cheer'
/** One-off moves; a new id replays the same move */
export type PipMove = { type: 'hop' | 'slip' | 'shake'; id: number }

interface PipProps {
  pose?: PipPose
  /** Pupils follow the pointer */
  track?: boolean
  /** Renders as a button; a click makes Pip hop and wave */
  label?: string
  className?: string
  scarf?: string
  /** The body leans a little toward the pointer (needs track) */
  lean?: boolean
  /** Plays a move whenever its id changes */
  move?: PipMove | null
  /** Replaces the built-in hop when Pip is clicked */
  onPoke?: () => void
}

/**
 * Pip, the Xentinel penguin. Drawn in flat shapes so he reads at 24px and at 400px.
 * Poses only move the flippers, so switching between them is a cheap transform.
 */
export function Pip({ pose = 'stand', track = false, label, className, scarf = 'var(--red)', lean = false, move = null, onPoke }: PipProps) {
  const uid = useId().replace(/:/g, '')
  const svgRef = useRef<SVGSVGElement>(null)
  const pupilsRef = useRef<SVGGElement>(null)
  const leanRef = useRef<SVGGElement>(null)
  const reduced = useReducedMotion()
  const [hop, setHop] = useState(false)
  const [blink, setBlink] = useState(false)
  // Outside moves: hop, slip on the ice, or shake his head. A move plays until its timer marks it done
  const [doneId, setDoneId] = useState<number | null>(null)
  const moving = move && move.id !== doneId ? move.type : null
  useEffect(() => {
    if (!move) return
    const id = window.setTimeout(() => setDoneId(move.id), reduced ? 300 : move.type === 'slip' ? 1100 : 900)
    return () => window.clearTimeout(id)
  }, [move, reduced])

  // Pupils follow the pointer, at most 4px, one update per frame
  useEffect(() => {
    if (!track || reduced) return
    let frame = 0
    let x = 0
    let y = 0
    const update = () => {
      frame = 0
      const svg = svgRef.current
      const pupils = pupilsRef.current
      if (!svg || !pupils) return
      const box = svg.getBoundingClientRect()
      const cx = box.left + box.width / 2
      const cy = box.top + box.height * 0.34
      const dx = x - cx
      const dy = y - cy
      const dist = Math.hypot(dx, dy) || 1
      const reach = Math.min(1, dist / 240)
      pupils.style.transform = `translate(${((dx / dist) * 4 * reach).toFixed(2)}px, ${((dy / dist) * 4 * reach).toFixed(2)}px)`
      // The whole body tips toward the pointer, at most 4 degrees, pivoting on his feet
      if (lean && leanRef.current) {
        const tip = Math.max(-1, Math.min(1, dx / 600))
        leanRef.current.style.transform = `rotate(${(tip * 4).toFixed(2)}deg)`
      }
    }
    const onMove = (e: PointerEvent) => {
      x = e.clientX
      y = e.clientY
      if (!frame) frame = requestAnimationFrame(update)
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    return () => {
      window.removeEventListener('pointermove', onMove)
      cancelAnimationFrame(frame)
    }
  }, [track, reduced, lean])

  // An occasional blink, every 3 to 7 seconds
  useEffect(() => {
    if (reduced) return
    let timer: number
    const schedule = () => {
      timer = window.setTimeout(() => {
        setBlink(true)
        window.setTimeout(() => setBlink(false), 140)
        schedule()
      }, 3000 + Math.random() * 4000)
    }
    schedule()
    return () => window.clearTimeout(timer)
  }, [reduced])

  // A hop waves hello, unless he is already holding a pose like a cheer
  const shownPose: PipPose = hop || (moving === 'hop' && pose === 'stand') ? 'wave' : pose

  const art = (
    <svg
      ref={svgRef}
      className="pip-svg"
      viewBox="0 0 200 250"
      data-pose={shownPose}
      data-blink={blink || undefined}
      data-move={moving ?? undefined}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <clipPath id={`belly-${uid}`}>
          <path d="M100 18C58 18 36 58 36 118c0 64 26 108 64 108s64-44 64-108C164 58 142 18 100 18Z" />
        </clipPath>
      </defs>

      <ellipse className="pip-shadow" cx="100" cy="238" rx="54" ry="6" />
      <g ref={leanRef} className="pip-lean">

      {/* Feet */}
      <ellipse cx="80" cy="229" rx="19" ry="8" fill="var(--amber)" />
      <ellipse cx="120" cy="229" rx="19" ry="8" fill="var(--amber)" />

      {/* Flippers sit behind the body */}
      <g className="pip-flipper pip-flipper-l">
        <path className="pip-ink" d="M48 118C28 132 19 160 23 188c11-8 23-30 30-52Z" fill="var(--penguin)" />
      </g>
      <g className="pip-flipper pip-flipper-r">
        <path className="pip-ink" d="M152 118c20 14 29 42 25 70-11-8-23-30-30-52Z" fill="var(--penguin)" />
      </g>

      {/* Body */}
      <path className="pip-ink" d="M100 18C58 18 36 58 36 118c0 64 26 108 64 108s64-44 64-108C164 58 142 18 100 18Z" fill="var(--penguin)" />
      <path d="M66 50c-14 20-20 50-18 80 4-22 10-48 26-70Z" fill="#fff" opacity=".07" />

      {/* Face and belly */}
      <g clipPath={`url(#belly-${uid})`}>
        <circle cx="80" cy="86" r="25" fill="var(--snow)" />
        <circle cx="120" cy="86" r="25" fill="var(--snow)" />
        <path d="M100 96c-30 0-40 34-38 66 2 34 18 54 38 54s36-20 38-54c2-32-8-66-38-66Z" fill="var(--snow)" />
        <path d="M138 150c-2 36-16 62-38 66 30 6 44-30 44-60Z" fill="#d6e4ef" />
      </g>

      {/* Cheeks */}
      <ellipse cx="65" cy="108" rx="8" ry="5" fill="#ff8a8f" opacity=".45" />
      <ellipse cx="135" cy="108" rx="8" ry="5" fill="#ff8a8f" opacity=".45" />

      {/* Eyes */}
      <g className="pip-eyes">
        <g ref={pupilsRef} className="pip-pupils">
          <ellipse cx="84" cy="87" rx="7.5" ry="9" fill="var(--penguin)" />
          <ellipse cx="116" cy="87" rx="7.5" ry="9" fill="var(--penguin)" />
          <circle cx="86.5" cy="83.5" r="2.6" fill="#fff" />
          <circle cx="118.5" cy="83.5" r="2.6" fill="#fff" />
        </g>
      </g>

      {/* Beak */}
      <path d="M87 103q13-8 26 0-8 15-13 15t-13-15Z" fill="var(--amber)" />
      <path d="M90 105q10 4 20 0" fill="none" stroke="#c97c1f" strokeWidth="1.5" strokeLinecap="round" />

      {/* Scarf */}
      <g className="pip-scarf" style={{ color: scarf }}>
        <path d="M42 124q58 26 116 0l2 16q-60 28-120 0Z" fill="currentColor" />
        <path d="M44 131q56 24 113 0" fill="none" stroke="#fff" strokeOpacity=".28" strokeWidth="2" />
        <path d="M120 142c5 18 8 34 6 52l-15-2c2-16 0-32-5-46Z" fill="currentColor" />
        <path d="M120 142c5 18 8 34 6 52l-7-1c2-17 0-33-5-48Z" fill="#000" opacity=".16" />
        <path d="M113 192l-1 7M118 193v7M123 193l1 7" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      </g>
      </g>
    </svg>
  )

  if (!label) {
    return <span className={`pip ${className ?? ''}`}>{art}</span>
  }

  return (
    <button
      type="button"
      className={`pip pip-button ${hop ? 'is-hopping' : ''} ${className ?? ''}`}
      aria-label={label}
      onClick={() => {
        if (onPoke) return onPoke()
        if (hop) return
        setHop(true)
        window.setTimeout(() => setHop(false), reduced ? 600 : 900)
      }}
    >
      {art}
    </button>
  )
}
