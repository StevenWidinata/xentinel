import { part } from '../part'
import type { BoardInfo } from '../types'
import { DEFAULT_ROUNDS, ROUND_CHOICES, kindsKey, readEchoOptions, writeEchoOptions } from './logic'
import { EchoOptions } from './Options'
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
  Local: part(() => import('./LocalRound').then((m) => m.EchoRound)),
  Room: part(() => import('./RoomRound').then((m) => m.EchoRoomRound)),
  firstBoard,
}
