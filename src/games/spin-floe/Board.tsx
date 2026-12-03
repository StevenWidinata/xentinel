import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { useT } from '../../i18n'
import { useReducedMotion } from '../../hooks/usePreferences'
import { readAnswer } from '../iceberg-sum/logic'
import { FACES, PLACE, SIDE, faceOf, facing, spinAt, toCss, type Cube, type FaceId } from './logic'
import './SpinFloe.css'

/*
  The pieces every way of playing Spin Floe shares: the turning cube, the net it
  unfolds into at the reveal, and the form for picking a face.

  Each face carries a shape and a colour (see [data-face] in SpinFloe.css), so it can
  be told apart without colour too.
*/

export function Shape({ id }: { id: FaceId }) {
  return (
    <svg className="face-shape" viewBox="0 0 24 24" aria-hidden="true">
      {id === 'circle' && <circle cx="12" cy="12" r="8.5" />}
      {id === 'triangle' && <path d="M12 3.5 21 19.5H3Z" />}
      {id === 'square' && <rect x="4" y="4" width="16" height="16" rx="1.5" />}
      {id === 'diamond' && <path d="M12 2.5 21.5 12 12 21.5 2.5 12Z" />}
      {id === 'star' && <path d="m12 2.8 2.7 5.9 6.4.7-4.8 4.3 1.4 6.3L12 16.8 6.3 20l1.4-6.3-4.8-4.3 6.4-.7Z" />}
      {id === 'cross' && <path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z" />}
    </svg>
  )
}

function FaceNums({ nums, per }: { nums: number[]; per: number }) {
  return (
    <ol className="face-nums" data-per={per}>
      {nums.map((n, i) => (
        <li key={i}>{n}</li>
      ))}
    </ol>
  )
}

/**
 * The cube, drifting and turning from the moment it mounts. Time only runs while it is
 * not paused; a room passes the round's start time instead, so the cube keeps going
 * even while the tab is in the background. Position and rotation are written straight
 * to the elements each frame, not through React.
 */
export function SpinCube({ cube, per, paused, startedAt }: { cube: Cube; per: number; paused: boolean; startedAt?: number }) {
  const t = useT()
  const reduced = useReducedMotion()
  const ref = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<HTMLDivElement>(null)
  // How far the cube can drift from the middle of the sea, in px, so it never leaves it
  const roam = useRef({ x: 0, y: 0 })
  const [front, setFront] = useState<FaceId>(cube.order[0])

  useEffect(() => {
    const scene = sceneRef.current
    const sea = scene?.parentElement
    if (!scene || !sea) return
    const measure = () => {
      // A tilted cube takes up more room than a flat face, so leave a margin for it
      const size = scene.offsetWidth * 1.45
      roam.current = { x: Math.max(0, (sea.clientWidth - size) / 2), y: Math.max(0, (sea.clientHeight - size) / 2) }
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(sea)
    return () => ro.disconnect()
  }, [])
  // Time spent turning so far, kept across pauses
  const elapsed = useRef(0)

  useEffect(() => {
    if (paused) return
    let last = performance.now()
    let raf = 0
    const frame = (now: number) => {
      elapsed.current = startedAt !== undefined ? Date.now() - startedAt : elapsed.current + (now - last)
      last = now
      const s = spinAt(cube, elapsed.current)
      const el = ref.current
      const scene = sceneRef.current
      if (el && scene) {
        if (reduced) {
          // No drifting or turning: the cube stays put, its face fades out and the next one fades in
          scene.style.transform = ''
          el.style.transform = toCss(facing(s.front))
          el.style.opacity = s.turn === 0 ? '1' : String(Math.abs(1 - 2 * s.turn))
        } else {
          const { x, y } = roam.current
          scene.style.transform = `translate3d(${(s.x * x).toFixed(1)}px, ${(s.y * y).toFixed(1)}px, 0) scale(${(1 + s.z * 0.07).toFixed(3)})`
          el.style.transform = toCss(s.q)
          el.style.opacity = '1'
        }
      }
      setFront((f) => (f === s.front ? f : s.front))
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [paused, cube, reduced, startedAt])

  const shown = faceOf(cube, front)
  return (
    <div ref={sceneRef} className="cube-scene" data-hidden={paused || undefined}>
      <div className="cube-tilt">
        <div ref={ref} className="cube" style={{ transform: toCss(spinAt(cube, 0).q) }} aria-hidden="true">
          {FACES.map((id) => {
            const face = faceOf(cube, id)
            return (
              <div key={id} className="cube-face" data-face={id} style={{ transform: `${PLACE[SIDE[id]].css} translateZ(calc(var(--cube) / 2))` }}>
                <Shape id={id} />
                <FaceNums nums={face.nums} per={per} />
              </div>
            )
          })}
        </div>
      </div>
      <div className="cube-shadow" aria-hidden="true" />
      {/* Screen readers hear each face as it comes to the front */}
      <p className="visually-hidden" aria-live="polite" aria-atomic="true">
        {paused ? t('cube.hidden') : t('cube.faceSays', { face: t(`cube.faces.${front}`), nums: shown.nums.join(', ') })}
      </p>
    </div>
  )
}

// Where each side lands in the net, in tiles from the front face
const NET: Record<string, [number, number]> = {
  front: [0, 0],
  top: [0, -1],
  bottom: [0, 1],
  left: [-1, 0],
  right: [1, 0],
  back: [2, 0],
}

/** The reveal: the cube opens out flat, every face with its total, the heaviest marked */
export function CubeNet({ cube, per, pick }: { cube: Cube; per: number; pick?: FaceId | null }) {
  const t = useT()
  return (
    <div className="cube-net-wrap">
      <ol className="cube-net" aria-label={t('cube.unfolded')}>
        {FACES.map((id, i) => {
          const face = faceOf(cube, id)
          const [x, y] = NET[SIDE[id]]
          const win = id === cube.winner
          return (
            <li
              key={id}
              className="net-face"
              data-face={id}
              data-win={win || undefined}
              data-pick={pick === id && !win ? true : undefined}
              style={{ gridColumn: x + 2, gridRow: y + 2, '--fx': x, '--fy': y, '--i': i } as CSSProperties}
              aria-label={t('cube.faceTotal', { face: t(`cube.faces.${id}`), sum: face.sum })}
            >
              <span className="net-head">
                <Shape id={id} />
                <span className="net-sum">{face.sum}</span>
              </span>
              <FaceNums nums={face.nums} per={per} />
              {win && <span className="net-tag">{t('cube.heaviest')}</span>}
              {pick === id && !win && <span className="net-tag">{t('cube.yourPick')}</span>}
            </li>
          )
        })}
      </ol>
    </div>
  )
}

interface PickProps {
  label: string
  withTotal: boolean
  onAnswer: (face: FaceId, total: number | null) => void
  /** Focus the first face when the form appears; on by default */
  focus?: boolean
}

/** Six face keys. In face mode a key answers at once; in total mode it selects, and the total goes with it */
export function PickForm({ label, withTotal, onAnswer, focus = true }: PickProps) {
  const t = useT()
  const id = useId()
  const [face, setFace] = useState<FaceId | null>(null)
  const [raw, setRaw] = useState('')
  const [error, setError] = useState<'face' | 'total' | null>(null)
  const first = useRef<HTMLElement>(null)
  const totalRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (focus) first.current?.focus({ preventScroll: true })
  }, [focus])

  if (!withTotal) {
    return (
      <fieldset className="cube-picks">
        <legend className="ctl-label">{label}</legend>
        <div className="cube-pick-row">
          {FACES.map((f, i) => (
            <button
              key={f}
              ref={i === 0 ? (first as React.RefObject<HTMLButtonElement>) : undefined}
              type="button"
              className="cube-pick"
              data-face={f}
              onClick={() => onAnswer(f, null)}
            >
              <Shape id={f} />
              <span>{t(`cube.faces.${f}`)}</span>
            </button>
          ))}
        </div>
      </fieldset>
    )
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!face) {
      setError('face')
      first.current?.focus()
      return
    }
    const value = readAnswer(raw)
    if (value === null) {
      setError('total')
      totalRef.current?.focus()
      return
    }
    onAnswer(face, value)
  }

  return (
    <form className="cube-picks" onSubmit={submit} noValidate>
      <fieldset className="cube-picks-set" aria-describedby={error === 'face' ? `${id}-err` : undefined}>
        <legend className="ctl-label">{label}</legend>
        <div className="cube-pick-row">
          {FACES.map((f, i) => (
            <label key={f} className="cube-pick" data-face={f}>
              <input
                ref={i === 0 ? (first as React.RefObject<HTMLInputElement>) : undefined}
                type="radio"
                name={id}
                checked={face === f}
                onChange={() => {
                  setFace(f)
                  if (error === 'face') setError(null)
                  totalRef.current?.focus({ preventScroll: true })
                }}
              />
              <Shape id={f} />
              <span>{t(`cube.faces.${f}`)}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="cube-total">
        <label htmlFor={`${id}-total`} className="ctl-label">
          {t('cube.total')}
        </label>
        <div className="ice-answer-row">
          <input
            ref={totalRef}
            id={`${id}-total`}
            className="input ice-answer-input"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="done"
            maxLength={6}
            value={raw}
            aria-invalid={error === 'total' || undefined}
            aria-describedby={error === 'total' ? `${id}-err` : undefined}
            onChange={(e) => {
              setRaw(e.target.value)
              if (error === 'total') setError(null)
            }}
          />
          <button type="submit" className="btn btn-primary">
            {t('cube.lockIn')}
          </button>
        </div>
      </div>
      {error && (
        <p id={`${id}-err`} className="field-error" role="alert">
          {error === 'face' ? t('cube.needFace') : t('cube.notNumber')}
        </p>
      )}
    </form>
  )
}
