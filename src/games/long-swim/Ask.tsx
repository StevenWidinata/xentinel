import { useEffect, useMemo, useRef } from 'react'
import { useT } from '../../i18n'
import { Choices as TokenChoices } from '../buzz-rush/Board'
import { Lines, sayText } from '../buzz-rush/Tokens'
import { useNumberKeys } from '../floe-gambit/hooks'
import { Choices as PictureChoices, Prompt } from '../floe-gambit/Pictures'
import '../floe-gambit/FloeGambit.css'
import type { Question } from './questions'

interface AskProps {
  q: Question
  /** The question's number, from 0 */
  i: number
  enabled: boolean
  /** The choice that missed, while the right one is shown */
  missed: number | null
  onPick: (choice: number) => void
}

/** One quick question: what it asks, what it is about, and the choices */
export function Ask({ q, i, enabled, missed, onPick }: AskProps) {
  const t = useT()
  const title = useRef<HTMLHeadingElement>(null)
  const revealed = missed !== null
  // Going from words to pictures swaps the buttons: focus that was on one lands on the question
  useEffect(() => {
    if (i && document.activeElement === document.body) title.current?.focus({ preventScroll: true })
  }, [i])
  // Buzz Rush's buttons take one of its questions, picked rather than typed
  const asked = useMemo(
    () => (q.form === 'tokens' ? { ...q.body, kind: 'maths' as const, maker: q.maker, answer: { type: 'choice' as const, choices: q.choices, index: q.answer } } : null),
    [q],
  )
  const text = q.form === 'tokens' ? sayText(t, q.body.text) : t(q.picture.kind === 'gap' && q.picture.n > 4 ? 'gambit.ask.gapTurned' : `gambit.ask.${q.picture.kind}`)
  return (
    <>
      <h2 ref={title} className="ls-title" tabIndex={-1} aria-live="polite">
        {text}
      </h2>
      {q.form === 'picture' ? (
        <>
          <div className="fg-prompt" data-kind={q.picture.kind}>
            <Prompt q={q.picture} />
          </div>
          <Keys onPick={onPick} />
          <PictureChoices q={q.picture} enabled={enabled} revealed={revealed} picked={missed} onPick={onPick} />
        </>
      ) : (
        <>
          {q.body.show?.length ? (
            <div className="br-sheet ls-sheet">
              <Lines lines={q.body.show} />
            </div>
          ) : null}
          <TokenChoices q={asked!} label={t('swim.answers')} enabled={enabled} revealed={revealed} picked={missed} onPick={onPick} focus={enabled} />
        </>
      )}
    </>
  )
}

function Keys({ onPick }: { onPick: (choice: number) => void }) {
  useNumberKeys(onPick)
  return null
}
