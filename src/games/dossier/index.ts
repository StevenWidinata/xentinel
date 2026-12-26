import { part } from '../part'
import type { BoardInfo } from '../types'
import { DEFAULT_ROUNDS, ROUND_CHOICES, readDossierOptions, writeDossierOptions } from './logic'
import { DossierOptions } from './Options'
import { firstBoard } from './room'

export const dossier: BoardInfo = {
  rounds: ROUND_CHOICES,
  defaultRounds: DEFAULT_ROUNDS,
  optionIds: ['study'],
  readOptions: (raw) => writeDossierOptions(readDossierOptions(raw)),
  // Seconds to study
  scoreTag: (raw) => String(readDossierOptions(raw).study),
  summary: (raw, t) => t('dossier.summary', { s: readDossierOptions(raw).study }),
  Options: DossierOptions,
  Local: part(() => import('./LocalRound').then((m) => m.DossierRound)),
  Room: part(() => import('./RoomRound').then((m) => m.DossierRoomRound)),
  firstBoard,
}
