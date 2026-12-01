import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Pip, type PipMove, type PipPose } from './Pip'
import { SpeechBubble } from './SpeechBubble'
import { useT, type TKey } from '../i18n'
import { play } from '../lib/sound'
import './PipHost.css'

const VISITED_KEY = 'xentinel-visited'

/** Read once per page load, so React re-renders and dev double renders never flip it */
const RETURNING = (() => {
  try {
    const seen = localStorage.getItem(VISITED_KEY) === '1'
    localStorage.setItem(VISITED_KEY, '1')
    return seen
  } catch {
    return false
  }
})()

/** Three numbers that add up to something you can hold in your head; a streak adds a fourth */
function makeSum(streak: number) {
  const count = streak >= 2 ? 4 : 3
  const pick = (lo: number, hi: number) => lo + Math.floor(Math.random() * (hi - lo + 1))
  return Array.from({ length: count }, (_, i) => (i === 0 ? pick(4, 19) : pick(6, streak >= 4 ? 48 : 29)))
}

const pickOne = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)]

type Said = { key: TKey; vars?: Record<string, string | number>; id: number }

export interface PipHostHandle {
  /** A passing remark, which gives way to what Pip was saying after a few seconds */
  remark: (key: TKey) => void
}

interface PipHostProps {
  /** Lets the page make Pip comment on things around him, like the buttons */
  onReady?: (handle: PipHostHandle) => void
}

/**
 * Pip as the host of the home page: he greets you, sets a warm-up sum in his bubble,
 * reacts to your answer, to the buttons you point at and to being poked one time too many.
 */
export function PipHost({ onReady }: PipHostProps) {
  const t = useT()
  const seq = useRef(0)
  const [base, setBase] = useState<Said>({ key: RETURNING ? 'pip.greetBack' : 'pip.greetFirst', id: 0 })
  const [aside, setAside] = useState<Said | null>(null)
  const [announce, setAnnounce] = useState('')
  const [pose, setPose] = useState<PipPose>('wave')
  const [move, setMove] = useState<PipMove | null>(null)

  const [nums, setNums] = useState(() => makeSum(0))
  const [answer, setAnswer] = useState('')
  const [result, setResult] = useState<'right' | 'wrong' | null>(null)
  const [streak, setStreak] = useState(0)
  const touched = useRef(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const pokes = useRef<number[]>([])
  const asideTimer = useRef(0)

  const say = useCallback((key: TKey, vars?: Said['vars'], opts: { aside?: boolean; announce?: boolean } = {}) => {
    seq.current += 1
    const said = { key, vars, id: seq.current }
    window.clearTimeout(asideTimer.current)
    if (opts.aside) {
      setAside(said)
      asideTimer.current = window.setTimeout(() => setAside(null), 3200)
    } else {
      setAside(null)
      setBase(said)
    }
    if (opts.announce) setAnnounce(t(key, vars))
  }, [t])

  const doMove = (type: PipMove['type']) => {
    seq.current += 1
    setMove({ type, id: seq.current })
  }

  // He settles from his hello wave into standing after a moment
  useEffect(() => {
    const id = window.setTimeout(() => setPose('stand'), 1600)
    return () => window.clearTimeout(id)
  }, [])

  // One nudge if nobody has touched the warm-up after a while
  useEffect(() => {
    const id = window.setTimeout(() => {
      if (!touched.current) say('pip.nudge', undefined, { aside: true })
    }, 14000)
    return () => window.clearTimeout(id)
  }, [say])

  // Coming back up to the surface after a dive gets a remark, once
  useEffect(() => {
    let dived = false
    let remarked = false
    const onScroll = () => {
      if (window.scrollY > window.innerHeight * 1.1) dived = true
      else if (dived && !remarked && window.scrollY < 80) {
        remarked = true
        say('pip.surface', undefined, { aside: true })
      }
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [say])

  useEffect(() => {
    onReady?.({ remark: (key) => say(key, undefined, { aside: true }) })
  }, [onReady, say])

  useEffect(() => () => window.clearTimeout(asideTimer.current), [])

  const onPoke = () => {
    touched.current = true
    const now = Date.now()
    pokes.current = [...pokes.current.filter((x) => now - x < 4000), now]
    const n = pokes.current.length
    if (n >= 5) {
      pokes.current = []
      doMove('slip')
      play('wrong')
      say('pip.slip', undefined, { aside: true, announce: true })
      return
    }
    doMove('hop')
    play('tap')
    say(`pip.poke${n}` as TKey, undefined, { aside: true, announce: true })
  }

  const total = nums.reduce((a, b) => a + b, 0)

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    touched.current = true
    if (result) {
      // "Another one"
      setNums(makeSum(streak))
      setAnswer('')
      setResult(null)
      setPose('stand')
      say(streak >= 2 ? 'pip.nextHarder' : 'pip.next')
      requestAnimationFrame(() => inputRef.current?.focus())
      return
    }
    const value = Number(answer.trim())
    if (!answer.trim() || !Number.isFinite(value)) {
      say('pip.empty', undefined, { aside: true, announce: true })
      doMove('shake')
      return
    }
    if (value === total) {
      setResult('right')
      setStreak((s) => s + 1)
      setPose('cheer')
      doMove('hop')
      play('correct')
      say(pickOne<TKey>(['pip.right1', 'pip.right2', 'pip.right3']), undefined, { announce: true })
    } else {
      setResult('wrong')
      setStreak(0)
      setPose('think')
      doMove('shake')
      play('wrong')
      say(pickOne<TKey>(['pip.wrong1', 'pip.wrong2']), { n: total }, { announce: true })
    }
  }

  const shown = aside ?? base

  return (
    <div className="pip-host">
      <SpeechBubble className="pip-host-bubble" line={t(shown.key, shown.vars)} lineKey={shown.id} tail="right">
        <form className="warmup" onSubmit={onSubmit} data-result={result ?? undefined}>
          <span className="warmup-label" id="warmup-label">
            {t('pip.warmup')}
          </span>
          <div className="warmup-row">
            <span className="warmup-sum" translate="no">
              {nums.join(' + ')} =
            </span>
            {result ? (
              <span className="warmup-answer" translate="no">
                {total}
              </span>
            ) : (
              <input
                ref={inputRef}
                className="warmup-input"
                name="answer"
                inputMode="numeric"
                autoComplete="off"
                enterKeyHint="go"
                maxLength={4}
                aria-labelledby="warmup-label"
                aria-describedby="warmup-sum"
                placeholder="?"
                value={answer}
                onChange={(e) => setAnswer(e.target.value.replace(/[^\d-]/g, ''))}
                onFocus={() => {
                  touched.current = true
                  setPose('think')
                }}
              />
            )}
            <button type="submit" className="warmup-go">
              {result ? t('pip.another') : t('pip.check')}
            </button>
          </div>
          <span id="warmup-sum" className="visually-hidden">
            {nums.join(' + ')}
          </span>
          {streak > 1 && <span className="warmup-streak">{t('pip.streak', { n: streak })}</span>}
        </form>
      </SpeechBubble>

      <div className="pip-host-pip">
        <Pip track lean pose={pose} move={move} label={t('pip.label')} onPoke={onPoke} />
      </div>

      <p className="visually-hidden" aria-live="polite">
        {announce}
      </p>
    </div>
  )
}
