import { useEffect, useMemo, useRef, useState } from 'react'
import { useT } from '../../i18n'
import { buzzDevice, play } from '../../lib/sound'
import { newSeed } from '../iceberg-sum/logic'
import type { LocalRoundProps } from '../types'
import { Floes, Sides } from './Floes'
import { ME, PIP, answer, move, newDuel, questionOf, tick } from './duel'
import { MOVE_MS, pointsFor, readGambitOptions } from './logic'
import { useInView, useNumberKeys } from './hooks'
import { AskPanel } from './Pictures'

/** One duel against Pip: the same question for both, and the first right answer moves */
export function GambitRound({ depth, options, last, paused, onPoint, onWrong, onNext }: LocalRoundProps) {
  const t = useT()
  const [d, setD] = useState(() => {
    const o = readGambitOptions(options)
    return newDuel(depth, newSeed(), o.time, o.kinds)
  })
  const { phase, pick, pipOut, how, end, board, i } = d
  // A new question only when the number changes, not on every tick
  const q = useMemo(() => questionOf(d), [d.i]) // eslint-disable-line react-hooks/exhaustive-deps
  const over = phase === 'over'
  const nextRef = useRef<HTMLButtonElement>(null)

  // Real time gone, in steps small enough that no change is skipped
  useEffect(() => {
    if (over || paused) return
    let then = performance.now()
    const id = window.setInterval(() => {
      const now = performance.now()
      const gone = Math.min(1000, now - then)
      then = now
      setD((x) => tick(x, gone))
    }, 100)
    return () => window.clearInterval(id)
  }, [over, paused])

  const enabled = phase === 'ask' && pick === null && !paused
  const choose = (n: number) => {
    if (!enabled) return
    const right = n === q.answer
    play(right ? 'correct' : 'wrong')
    buzzDevice(right ? 25 : 80)
    setD((x) => answer(x, n))
  }
  useNumberKeys(choose)

  const wrap = useRef<HTMLDivElement>(null)
  useInView(wrap, phase, i)
  useEffect(() => {
    if (phase === 'pip') play('buzz')
  }, [phase])

  const counted = useRef(false)
  const score = useRef(() => {})
  useEffect(() => {
    score.current = () => {
      const points = end ? pointsFor(board, ME, end.winner) : 0
      if (points > 0) onPoint(points)
      else onWrong()
    }
  })
  useEffect(() => {
    if (!over || counted.current) return
    counted.current = true
    score.current()
    const id = window.setTimeout(() => nextRef.current?.focus({ preventScroll: true }), 60)
    return () => window.clearTimeout(id)
  }, [over])

  const meOut = pick !== null && pick !== q.answer
  let mine = t('gambit.says.thinking')
  if (over) mine = ''
  else if (phase === 'move') mine = t('gambit.says.move')
  else if (meOut) mine = t('gambit.says.out')
  else if (phase !== 'ask') mine = ''
  let pips = t('gambit.says.thinking')
  if (over) pips = ''
  else if (phase === 'pip') pips = t('gambit.says.pipMove')
  else if (pipOut) pips = t('gambit.says.out')
  else if (phase !== 'ask') pips = ''

  let status = t('gambit.status.ask')
  if (phase === 'move') status = t('gambit.status.move')
  else if (phase === 'pip') status = t('gambit.status.pip', { name: 'Pip' })
  else if (phase === 'between') status = t(`gambit.status.${how!}`)
  else if (meOut) status = t('gambit.status.meOut', { name: 'Pip' })
  else if (pipOut) status = t('gambit.status.pipOut', { name: 'Pip' })

  const points = end ? pointsFor(board, ME, end.winner) : 0
  const result = end?.winner === ME ? 'win' : end?.winner === PIP ? 'loss' : 'level'

  return (
    <div className="fg-board" ref={wrap} data-phase={phase}>
      <div className="fg-play">
        <Sides left={{ name: t('play.you'), says: mine, on: phase === 'move' }} right={{ name: 'Pip', says: pips, on: phase === 'pip' }} />
        <Floes board={board} me={ME} rival="Pip" last={d.last} live={phase === 'move' && !paused} onMove={(m) => { play('tap'); setD((x) => move(x, m)) }} />
      </div>

      <div className="fg-panel">
        {over ? (
          <div className="fg-end">
            <h2 className="fg-title">{t(`gambit.end.${result}`, { name: 'Pip' })}</h2>
            <p className="ice-result" data-kind={result === 'win' ? 'right' : 'miss'} role="status">
              {result === 'level' ? t('gambit.end.levelPoints', { points }) : t(`gambit.end.${end!.how}${result === 'win' ? 'Me' : 'Pip'}`, { points, name: 'Pip' })}
            </p>
            <button ref={nextRef} type="button" className="btn btn-primary" onClick={onNext}>
              {last ? t('iceberg.seeResults') : t('gambit.next')}
            </button>
          </div>
        ) : paused ? (
          <p className="fg-hidden">{t('gambit.hidden')}</p>
        ) : (
          <AskPanel
            q={q}
            depth={depth}
            i={i}
            clock={phase === 'ask' ? { left: Math.max(0, d.time * 1000 - d.ms), total: d.time * 1000 } : phase === 'move' ? { left: Math.max(0, MOVE_MS - d.ms), total: MOVE_MS } : null}
            enabled={enabled}
            revealed={phase !== 'ask'}
            picked={pick}
            onPick={choose}
            status={status}
          />
        )}
      </div>
    </div>
  )
}
