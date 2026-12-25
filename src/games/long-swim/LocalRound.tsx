import { useEffect, useMemo, useRef, useState } from 'react'
import { useT } from '../../i18n'
import { buzzDevice, play } from '../../lib/sound'
import { useSettings } from '../../store/settings'
import { newSeed } from '../iceberg-sum/logic'
import type { LocalRoundProps } from '../types'
import { Ask } from './Ask'
import { readSwimOptions } from './logic'
import { ME, choose, field, newMatch, shownAt, standings, stop, tick, waiting } from './match'
import { QUESTIONS, questionAt } from './questions'
import { Water, type Lane } from './Water'
import './LongSwim.css'

const clockText = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** A whole swim alone: you and six penguins, one question after another */
export function SwimRound({ depth, options, paused, onPoint, onWrong, onNext }: LocalRoundProps) {
  const t = useT()
  const showTimer = useSettings((s) => s.showTimer)
  const [m, setM] = useState(() => newMatch(depth, newSeed(), readSwimOptions(options)))
  const [asking, setAsking] = useState(false)
  const { me, end, plan, passed } = m
  const over = end !== null
  const i = shownAt(m)
  const dry = i >= QUESTIONS
  // A new question only when the number changes, not on every tick
  const q = useMemo(() => (dry ? null : questionAt(m.depth, m.seed, i, m.kinds)), [dry, i, m.depth, m.seed, m.kinds])

  // Real time gone; a phone that slept picks up where it was
  useEffect(() => {
    if (over || paused) return
    let then = performance.now()
    const id = window.setInterval(() => {
      const now = performance.now()
      const gone = Math.min(1000, now - then)
      then = now
      setM((x) => tick(x, gone))
    }, 100)
    return () => window.clearInterval(id)
  }, [over, paused])

  const wait = waiting(m)
  const enabled = !over && !paused && !wait && !dry
  const pick = (choice: number) => {
    if (!enabled) return
    const next = choose(m, choice)
    if (next === m) return
    setM(next)
    if (next.picked!.right) return onPoint(1)
    onWrong()
    play('wrong')
    buzzDevice(80)
  }

  const all = standings(m)
  const inWater = field(m)
  const place = inWater.findIndex((s) => s.id === ME) + 1
  const keep = plan[Math.min(passed, plan.length - 1)]
  const leavingNow = new Set(over ? [] : inWater.slice(keep).map((s) => s.id))
  const nameOf = (id: string) => (id === ME ? t('play.you') : m.rivals.find((r) => r.id === id)!.name)
  const lanes: Lane[] = all.map((s) => ({ id: s.id, name: nameOf(s.id), right: s.right, me: s.id === ME, out: m.out[s.id], last: leavingNow.has(s.id) }))

  // Who has just left, said once as it happens
  const gone = Object.keys(m.out).filter((id) => m.out[id] === passed)
  useEffect(() => {
    if (passed && !over) play('buzz')
  }, [passed, over])

  const nextRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!over) return
    window.scrollTo({ top: 0 })
    const id = window.setTimeout(() => nextRef.current?.focus({ preventScroll: true }), 60)
    return () => window.clearTimeout(id)
  }, [over])

  const left = (passed + 1) * m.leg - m.now
  const answered = me.right + m.missed

  return (
    <div className="ls-board">
      <div className="ls-side">
        <div className="ls-check">
          <p>
            {over ? t('swim.checkpointsDone', { n: passed, total: plan.length }) : t('swim.checkpoint', { n: passed + 1, total: plan.length })}
          </p>
          {!over && showTimer && (
            <p className="ls-clock" role="timer" aria-label={t('swim.untilCheckpoint')} data-low={left <= 10000 || undefined}>
              {clockText(left)}
            </p>
          )}
        </div>
        <Water lanes={lanes} />
        <p className="ls-gone" role="status">
          {gone.length && !over ? t('swim.gone', { name: gone.map(nameOf).join(', ') }) : ''}
        </p>
      </div>

      <div className="ls-panel">
        {end ? (
          <div className="ls-end">
            <h2 className="ls-title">{t(`swim.end.${end.how}`, { n: passed, total: plan.length })}</h2>
            <p className="ice-result" data-kind={end.how === 'won' ? 'right' : 'miss'} role="status">
              {t('swim.end.points', { points: me.right })}
            </p>
            <dl className="ls-stats">
              <div>
                <dt>{t('swim.end.place')}</dt>
                <dd>{t('swim.end.placeOf', { n: end.place, total: end.of })}</dd>
              </div>
              <div>
                <dt>{t('swim.end.accuracy')}</dt>
                <dd>{answered ? Math.round((me.right / answered) * 100) : 0}%</dd>
              </div>
              <div>
                <dt>{t('swim.end.pace')}</dt>
                <dd>{me.right ? t('swim.end.seconds', { n: Math.round(m.now / me.right / 1000) }) : t('swim.end.none')}</dd>
              </div>
            </dl>
            <button ref={nextRef} type="button" className="btn btn-primary" onClick={onNext}>
              {t('iceberg.seeResults')}
            </button>
          </div>
        ) : paused ? (
          <p className="ls-note">{t('gambit.hidden')}</p>
        ) : (
          <>
            <p className="ls-meta">
              <span>{t('swim.question', { n: Math.min(i + 1, QUESTIONS) })}</span>
              <span className="ls-place" data-last={leavingNow.has(ME) || undefined}>
                {leavingNow.has(ME) ? t('swim.last', { name: nameOf(inWater[place - 2].id) }) : t('swim.place', { n: place, total: inWater.length })}
              </span>
            </p>
            {q ? <Ask q={q} i={i} enabled={enabled} missed={wait ? m.picked!.choice : null} onPick={pick} /> : <h2 className="ls-title">{t('swim.dry', { n: QUESTIONS })}</h2>}
            <div className="ls-foot">
              <p className="ls-note" role="status">
                {wait ? t('swim.wait', { n: Math.ceil((me.wait - m.now) / 1000) }) : ''}
              </p>
              {asking ? (
                <span className="ls-stop">
                  <button type="button" className="btn btn-quiet" autoFocus onClick={() => setAsking(false)}>
                    {t('swim.keepOn')}
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={() => setM(stop)}>
                    {t('swim.stopNow')}
                  </button>
                </span>
              ) : (
                <button type="button" className="btn btn-quiet" onClick={() => setAsking(true)}>
                  {t('swim.stop')}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
