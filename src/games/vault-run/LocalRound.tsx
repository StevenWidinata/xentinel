import { useEffect, useMemo, useRef, useState } from 'react'
import { useT } from '../../i18n'
import { buzzDevice, play } from '../../lib/sound'
import { newSeed } from '../iceberg-sum/logic'
import type { LocalRoundProps } from '../types'
import { Clues, Dials, Door, VaultClock } from './Board'
import { JAM_MS, makeVault, opens, pointsFor, readVaultOptions } from './logic'
import { clock } from './text'

type Said = { kind: 'opened'; n: number } | { kind: 'wrong'; code: string } | null

/** One vault, solo: every piece of every clue is on this phone, and one clock covers all the locks */
export function VaultRound({ depth, options, last, paused, onPoint, onWrong, onNext }: LocalRoundProps) {
  const t = useT()
  const o = readVaultOptions(options)
  const total = o.time * 60000
  const [seed] = useState(newSeed)
  const locks = useMemo(() => makeVault(depth, seed, o.locks), [depth, seed, o.locks])
  const [opened, setOpened] = useState(0)
  const zeros = () => locks[0].code.map(() => 0)
  const [values, setValues] = useState<number[]>(zeros)
  const [left, setLeft] = useState(total)
  const [jam, setJam] = useState(0)
  const [said, setSaid] = useState<Said>(null)
  const board = useRef<HTMLDivElement>(null)
  const nextRef = useRef<HTMLButtonElement>(null)

  const open = opened === locks.length
  const over = open || left === 0
  const at = Math.min(opened, locks.length - 1)
  const lock = locks[at]
  const points = pointsFor(opened, locks.length, left)

  // Real time gone, not ticks counted: a long clock would drift on a busy phone
  useEffect(() => {
    if (over || paused) return
    let then = performance.now()
    const id = window.setInterval(() => {
      const now = performance.now()
      const gone = now - then
      then = now
      setLeft((v) => Math.max(0, v - gone))
      setJam((v) => Math.max(0, v - gone))
    }, 100)
    return () => window.clearInterval(id)
  }, [over, paused])

  const counted = useRef(false)
  const score = useRef(() => {})
  useEffect(() => {
    score.current = () => (points > 0 ? onPoint(points) : onWrong())
  })
  const overAt = useRef(0)
  useEffect(() => {
    if (!over || counted.current) return
    counted.current = true
    overAt.current = performance.now()
    score.current()
    if (!open) play('wrong')
    const id = window.setTimeout(() => nextRef.current?.focus({ preventScroll: true }), 60)
    return () => window.clearTimeout(id)
  }, [over, open])

  const attempt = () => {
    if (over || paused || jam > 0) return
    if (!opens(lock, values)) {
      setJam(JAM_MS)
      setSaid({ kind: 'wrong', code: values.join(' ') })
      play('wrong')
      buzzDevice(80)
      return
    }
    setOpened(opened + 1)
    setSaid({ kind: 'opened', n: opened + 1 })
    if (opened + 1 === locks.length) return
    play('correct')
    buzzDevice(25)
    setValues(zeros())
    // On to the next lock's first dial, without the page jumping
    board.current?.querySelector<HTMLElement>('.vr-wheel')?.focus({ preventScroll: true })
  }

  const next = () => {
    // The Enter that opened the door must not press this too
    if (performance.now() - overAt.current > 250) onNext()
  }

  const jamSecs = Math.ceil(jam / 1000)
  let status = t('vault.status.start')
  if (said?.kind === 'opened') status = t('vault.status.opened', { n: said.n })
  else if (said?.kind === 'wrong') status = t(jam > 0 ? 'vault.status.jammed' : 'vault.status.again', { code: said.code })

  return (
    <div className="vr-board" ref={board} data-phase={over ? 'reveal' : 'play'}>
      <Door locks={locks.length} opened={opened} open={open} jammed={jam > 0 && !over}>
        {!open && (
          <>
            <Dials lock={lock} values={over ? lock.code : values} onChange={setValues} onTry={attempt} fixed={over} />
            {!over && (
              <button type="button" className="btn btn-primary vr-try" aria-disabled={jam > 0 || undefined} onClick={attempt}>
                {jam > 0 ? t('vault.jammed', { n: jamSecs }) : t('vault.try')}
              </button>
            )}
          </>
        )}
      </Door>

      <div className="vr-panel">
        {over ? (
          <div className="vr-end">
            <h2 className="vr-title">{open ? t('vault.door') : t('vault.timeUp')}</h2>
            <p className="ice-result" data-kind={open ? 'right' : 'miss'} role="status">
              {t('vault.result', { n: opened, total: locks.length, points })}
            </p>
            <p className="vr-rule">{open ? t('vault.doorLeft', { time: clock(left) }) : t('vault.itWas', { n: at + 1, code: lock.code.join(' ') })}</p>
            <button ref={nextRef} type="button" className="btn btn-primary" onClick={next}>
              {last ? t('iceberg.seeResults') : t('vault.next')}
            </button>
          </div>
        ) : (
          <>
            <VaultClock left={left} total={total} />
            <Clues lock={lock} at={at} locks={locks.length} before={at ? locks[at - 1].code : undefined} hidden={paused} />
            <p className="vr-status" role="status">
              {status}
            </p>
          </>
        )}
        {over && !open && <Clues lock={lock} at={at} locks={locks.length} before={at ? locks[at - 1].code : undefined} />}
      </div>
    </div>
  )
}
