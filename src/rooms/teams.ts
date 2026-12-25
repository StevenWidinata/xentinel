import type { Team } from './protocol'

/*
  Two teams in a room, for the games that race them. The host's picks are kept in the
  room's state; anyone not picked yet goes to the smaller team, in seat order, so every
  phone works out the same split without being told.
*/

export type Teams = Record<string, Team>

/** With fewer players than this, everyone is one team */
export const TWO_TEAMS_FROM = 4

export function teamsOf(ids: readonly string[], picks: Teams = {}): Teams {
  if (ids.length < TWO_TEAMS_FROM) return Object.fromEntries(ids.map((id) => [id, 0 as const]))
  const out: Teams = {}
  const count = [0, 0]
  const put = (id: string, team: Team) => {
    out[id] = team
    count[team] += 1
  }
  for (const id of ids) if (id in picks) put(id, picks[id])
  for (const id of ids) if (!(id in picks)) put(id, count[1] < count[0] ? 1 : 0)
  return out
}

/** Two even teams at random; the odd player out may land on either */
export function shuffleTeams(ids: readonly string[], random: () => number = Math.random): Teams {
  const pool = [...ids]
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  const first = random() < 0.5 ? 0 : 1
  return Object.fromEntries(pool.map((id, i) => [id, ((i + first) % 2) as Team]))
}

export const isRace = (teams: Teams | undefined) => new Set(Object.values(teams ?? {})).size > 1

/** A team's score: everyone on it scores the same, and it stands even if some of them left */
export const teamScore = (team: Team, teams: Teams, scores: Record<string, number>) => Math.max(0, ...Object.keys(scores).filter((id) => teams[id] === team).map((id) => scores[id]))
