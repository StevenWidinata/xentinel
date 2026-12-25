import type { CSSProperties } from 'react'
import { useT } from '../../i18n'

/*
  The water: a lane for each swimmer, who is as far along it as they have right answers.
  Lanes never change places, so an eye on one can stay there.
*/

function Swimmer({ me }: { me?: boolean }) {
  return (
    <svg className="ls-swimmer" viewBox="0 0 44 24" aria-hidden="true">
      <path className="ls-wake" d="M1 12h7M3 17h5" />
      <path className="ls-body" d="M8 13C12 4 24 3 32 6c6 2 8 5 8 7s-3 5-9 6C22 21 12 20 8 13Z" />
      <path className="ls-belly" d="M12 15c6 5 18 4 24 1-3-3-16-3-24-1Z" />
      <path className="ls-flipper" d="M22 11c-4 1-8 4-9 8 5 0 9-2 12-6Z" />
      <circle cx="34" cy="10" r="1.6" className="ls-eye" />
      <path className="ls-beak" d="M39 11l5 2-5 2Z" />
      {me && <path className="ls-scarf" d="M28 5.2c2 4 2 10 0 14l3.5-.6c2-4 2-9 0-13Z" />}
    </svg>
  )
}

export interface Lane {
  id: string
  name: string
  right: number
  me?: boolean
  /** The checkpoint they left at */
  out?: number
  /** Would leave if the checkpoint were now */
  last?: boolean
}

export function Water({ lanes }: { lanes: Lane[] }) {
  const t = useT()
  // The leader is never at the very end: there is always more water
  const far = Math.max(6, ...lanes.map((l) => l.right)) * 1.12
  return (
    <ol className="ls-water" aria-label={t('swim.water')}>
      {lanes.map((l) => (
        <li key={l.id} className="ls-lane" data-me={l.me || undefined} data-out={l.out ? true : undefined} data-last={l.last || undefined}>
          <span className="ls-name">{l.name}</span>
          <span className="ls-track" style={{ '--at': l.right / far } as CSSProperties}>
            <span className="ls-run">
              <Swimmer me={l.me} />
            </span>
          </span>
          <span className="ls-count">
            {l.right}
            <span className="visually-hidden">{l.out ? t('swim.leftAt', { n: l.out }) : l.last ? t('swim.wouldLeave') : ''}</span>
          </span>
        </li>
      ))}
    </ol>
  )
}
