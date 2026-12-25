import type { BoardInfo } from '../types'
import { DEFAULT_ROUNDS, ROUND_CHOICES, kindsKey, readEchoOptions, writeEchoOptions } from './logic'
import { EchoRound } from './LocalRound'
import { EchoOptions } from './Options'
import { EchoRoomRound } from './RoomRound'
import { firstBoard } from './room'
import { MARK } from './text'

export const echoCount: BoardInfo = {
  rounds: ROUND_CHOICES,
  defaultRounds: DEFAULT_ROUNDS,
  optionIds: ['kinds', 'speed', 'time'],
  readOptions: (raw) => writeEchoOptions(readEchoOptions(raw)),
  // Kinds, speed and seconds: "wfpr-normal-15"
  scoreTag: (raw) => {
    const o = readEchoOptions(raw)
    return `${kindsKey(o.kinds)}-${o.speed}-${o.time}`
  },
  summary: (raw, t) => {
    const o = readEchoOptions(raw)
    return t('echo.summary', { kinds: o.kinds.map((k) => MARK[k]).join(' '), speed: t(`echo.reads.${o.speed}`), s: o.time })
  },
  Options: EchoOptions,
  Local: EchoRound,
  Room: EchoRoomRound,
  firstBoard,
}
