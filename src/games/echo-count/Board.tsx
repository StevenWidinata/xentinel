import type { CSSProperties } from 'react'
import { Pip, type PipPose } from '../../components/Pip'
import { SpeechBubble } from '../../components/SpeechBubble'
import { useT } from '../../i18n'
import type { Question } from './logic'
import { phrases } from './text'
import './EchoCount.css'

/*
  Pip on his floe, reading. Every step he says goes down through the water as an echo, one
  ring further out each time, so players can see how far along he is without any numbers.
  At the reveal the steps are written over the rings, each with the total it made.
*/

/** Ring radii, in px from Pip's floe: evenly spread so the last one nears the sea floor */
const radius = (i: number, n: number) => 44 + ((i + 1) * 190) / n

interface EchoSeaProps {
  steps: number
  /** The step being read, -1 before the first; null when nothing is being read */
  reading: number | null
  /** What the bubble says, and whether it is a step of the question, set large */
  line: string
  lineKey: string
  large?: boolean
  /** Said to screen readers: a step nobody can hear */
  spoken?: string
  pose: PipPose
  /** The question, once it can be shown */
  shown?: Question
}

export function EchoSea({ steps, reading, line, lineKey, large, spoken = '', pose, shown }: EchoSeaProps) {
  const t = useT()
  const heard = reading === null ? steps : reading + 1
  return (
    <div className="ec-sea" data-shown={shown ? '' : undefined}>
      <div className="ec-water">
        <svg className="ec-rings" viewBox="0 0 800 280" width="800" height="280" role="img" aria-label={t('echo.progress', { n: heard, total: steps })}>
          {Array.from({ length: steps }, (_, i) => (
            <circle key={i} cx="400" cy="0" r={radius(i, steps)} data-on={i < heard || undefined} data-now={i === reading || undefined} />
          ))}
        </svg>
      </div>
      <div className="ec-host" aria-hidden="true">
        <div className="ec-pip">
          <Pip pose={pose} track lean />
        </div>
        <div className="ec-floe" />
      </div>
      <SpeechBubble className={large ? 'ec-bubble ec-bubble-step' : 'ec-bubble'} line={line} lineKey={lineKey} tail="left" />
      {shown && <Steps q={shown} />}
      <p className="visually-hidden" aria-live="assertive" aria-atomic="true">
        {spoken}
      </p>
    </div>
  )
}

/** Every step as Pip said it, with the total after it, so a slip is easy to find */
function Steps({ q }: { q: Question }) {
  const t = useT()
  return (
    <ol className="ec-steps" aria-label={t('echo.steps')}>
      {phrases(q, t).map((said, i) => (
        <li key={i} style={{ '--i': i } as CSSProperties}>
          <span>{said}</span>
          <span className="ec-total">{i > 0 && `= ${q.totals[i]}`}</span>
        </li>
      ))}
    </ol>
  )
}
