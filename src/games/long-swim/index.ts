import type { BoardInfo } from '../types'
import { SwimRound } from './LocalRound'
import { kindsKey, readSwimOptions, writeSwimOptions } from './logic'
import { SwimOptionsControls } from './Options'
import { KINDS } from './questions'

export const longSwim: BoardInfo = {
  // One swim is the whole match
  rounds: [1],
  defaultRounds: 1,
  optionIds: ['kinds', 'leg'],
  readOptions: (raw) => writeSwimOptions(readSwimOptions(raw)),
  // Kinds and minutes: "spvl-3"
  scoreTag: (raw) => {
    const o = readSwimOptions(raw)
    return `${kindsKey(o.kinds)}-${o.leg}`
  },
  summary: (raw, t) => {
    const o = readSwimOptions(raw)
    return t('swim.summary', { kinds: o.kinds.length === KINDS.length ? t('buzz.allKinds') : o.kinds.map((k) => t(`swim.kind.${k}`)).join(', '), n: o.leg })
  },
  Options: SwimOptionsControls,
  Local: SwimRound,
}
