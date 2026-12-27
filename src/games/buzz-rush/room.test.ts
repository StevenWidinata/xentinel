import { describe, expect, it } from 'vitest'
import { initialState, roomStateSchema, type RoomState } from '../../rooms/protocol'
import { MAKERS, makeQuestion } from './logic'
import { advance, answerSchema, boardSchema, buzzSchema, firstBoard, leavers, readBoard, takeAnswer, takeBuzz, timeOut, timeUp, type Board } from './room'

const [ANA, BUDI, CAL] = ['anaaaaaaaaaa', 'budiiiiiiiii', 'calllllllllll'.slice(0, 12)]
const SEED = 12345
const present = [ANA, BUDI, CAL]

/** A room three questions into a five-question match, nobody buzzed yet */
function room(board: Partial<Board> = {}): RoomState {
  return {
    ...initialState(ANA, 'buzz-rush', 'mid', 8, 5),
    phase: 'playing',
    round: 3,
    scores: { [ANA]: 10, [BUDI]: 0, [CAL]: 0 },
    board: { seed: SEED, recent: [], tries: [], reveal: null, ...board },
  }
}

const q = makeQuestion('mid', SEED)
const right = q.answer.type === 'number' ? q.answer.value : q.answer.index
const wrong = q.answer.type === 'number' ? q.answer.value + 1 : (q.answer.index + 1) % 4
const board = (s: RoomState) => readBoard(s)!

describe('what travels through a room', () => {
  it('starts every match on a fresh board that every phone can read', () => {
    expect(boardSchema.safeParse(firstBoard()).success).toBe(true)
    expect(roomStateSchema.safeParse(room()).success).toBe(true)
  })

  it('keeps every maker id a phone can send as the recent list', () => {
    for (const m of MAKERS) expect(boardSchema.safeParse({ ...firstBoard(), recent: [m.id] }).success).toBe(true)
  })

  it('throws out buzzes and answers that do not fit', () => {
    expect(buzzSchema.safeParse({ round: 3, seed: SEED }).success).toBe(true)
    expect(answerSchema.safeParse({ round: 3, seed: SEED, value: 42 }).success).toBe(true)
    for (const value of [1.5, '42', null, 1e9]) expect(answerSchema.safeParse({ round: 3, seed: SEED, value }).success).toBe(false)
    expect(buzzSchema.safeParse({ round: 0, seed: SEED }).success).toBe(false)
  })
})

describe('the buzzer race', () => {
  it('gives the buzzer to the first buzz, and ignores the rest until it is free', () => {
    const s = takeBuzz(room(), BUDI, SEED, 3, present)
    expect(s.buzzed).toBe(BUDI)
    expect(takeBuzz(s, CAL, SEED, 3, present)).toBe(s)
  })

  it('ignores a buzz for another question, from someone out, absent or only watching', () => {
    const r = room()
    expect(takeBuzz(r, BUDI, SEED + 1, 3, present)).toBe(r)
    expect(takeBuzz(r, BUDI, SEED, 2, present)).toBe(r)
    expect(takeBuzz({ ...r, lockedOut: [BUDI] }, BUDI, SEED, 3, present).buzzed).toBeNull()
    expect(takeBuzz(r, BUDI, SEED, 3, [ANA, CAL])).toBe(r)
    expect(takeBuzz(r, 'watcherwatch', SEED, 3, [...present, 'watcherwatch'])).toBe(r)
    const shown = room({ reveal: { how: 'time' } })
    expect(takeBuzz(shown, BUDI, SEED, 3, present)).toBe(shown)
  })

  it('scores a right answer 10 and ends the question', () => {
    const s = takeAnswer(takeBuzz(room(), BUDI, SEED, 3, present), BUDI, 'Budi', q, right, SEED, 3, present)
    expect(s.scores[BUDI]).toBe(10)
    expect(s.buzzed).toBeNull()
    expect(board(s).reveal).toEqual({ how: 'right' })
    expect(board(s).tries).toEqual([{ id: BUDI, name: 'Budi', right: true, late: false }])
  })

  it('takes 5 for a wrong answer, locks that player out, and opens the race again', () => {
    const s = takeAnswer(takeBuzz(room(), ANA, SEED, 3, present), ANA, 'Ana', q, wrong, SEED, 3, present)
    expect(s.scores[ANA]).toBe(5)
    expect(s.lockedOut).toEqual([ANA])
    expect(s.buzzed).toBeNull()
    expect(board(s).reveal).toBeNull()
    expect(takeBuzz(s, ANA, SEED, 3, present).buzzed).toBeNull()
    expect(takeBuzz(s, CAL, SEED, 3, present).buzzed).toBe(CAL)
  })

  it('only hears an answer from whoever holds the buzzer', () => {
    const s = takeBuzz(room(), BUDI, SEED, 3, present)
    expect(takeAnswer(s, CAL, 'Cal', q, right, SEED, 3, present)).toBe(s)
    expect(takeAnswer(room(), CAL, 'Cal', q, right, SEED, 3, present).scores[CAL]).toBe(0)
  })

  it('treats a choice that is not one of the four as no answer at all', () => {
    const choice = Array.from({ length: 50 }, (_, i) => makeQuestion('mid', i)).find((x) => x.answer.type === 'choice')!
    const s = takeBuzz(room(), BUDI, SEED, 3, present)
    expect(takeAnswer(s, BUDI, 'Budi', choice, 7, SEED, 3, present)).toBe(s)
  })

  it('takes 5 from a buzzer who runs out of time, marked as late', () => {
    const s = timeOut(takeBuzz(room(), CAL, SEED, 3, present), CAL, 'Cal', SEED, 3, present)
    expect(s.scores[CAL]).toBe(-5)
    expect(s.lockedOut).toEqual([CAL])
    expect(board(s).tries).toEqual([{ id: CAL, name: 'Cal', right: false, late: true }])
    // A time-out that arrives after the buzzer answered changes nothing
    const answered = takeAnswer(takeBuzz(room(), CAL, SEED, 3, present), CAL, 'Cal', q, right, SEED, 3, present)
    expect(timeOut(answered, CAL, 'Cal', SEED, 3, present)).toBe(answered)
  })

  it('reveals with nobody right once everyone still here is out', () => {
    let s = room()
    for (const [id, name] of [
      [ANA, 'Ana'],
      [BUDI, 'Budi'],
    ]) {
      s = takeAnswer(takeBuzz(s, id, SEED, 3, [ANA, BUDI]), id, name, q, wrong, SEED, 3, [ANA, BUDI])
    }
    // Cal has left, so the two who are here being out ends it
    expect(board(s).reveal).toEqual({ how: 'nobody' })
    expect(board(s).tries.map((t) => t.id)).toEqual([ANA, BUDI])
  })

  it('reveals the answer when the clock to buzz runs out, but not while someone is answering', () => {
    expect(board(timeUp(room(), SEED, 3)).reveal).toEqual({ how: 'time' })
    const held = takeBuzz(room(), BUDI, SEED, 3, present)
    expect(timeUp(held, SEED, 3)).toBe(held)
  })
})

describe('moving on', () => {
  it('deals the next question with the last one remembered, buzzer free, nobody out', () => {
    const shown = { ...room({ reveal: { how: 'right' }, recent: ['add'] }), lockedOut: [ANA] }
    const s = advance(shown, SEED, 3, 'days')
    expect(s.round).toBe(4)
    expect(s.lockedOut).toEqual([])
    expect(board(s).reveal).toBeNull()
    expect(board(s).tries).toEqual([])
    expect(board(s).recent).toEqual(['add', 'days'])
    expect(board(s).seed).not.toBe(SEED)
  })

  it('remembers only the last eight sorts asked', () => {
    const recent = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
    expect(board(advance(room({ reveal: { how: 'time' }, recent }), SEED, 3, 'i')).recent).toEqual([...recent.slice(1), 'i'])
  })

  it('goes to the results after the last question, and never before the reveal', () => {
    const last = { ...room({ reveal: { how: 'time' } }), round: 5 }
    expect(advance(last, SEED, 5, 'add').phase).toBe('results')
    const open = room()
    expect(advance(open, SEED, 3, 'add')).toBe(open)
  })

  it('lets every phone deal the same question from the board', () => {
    const b = { ...firstBoard(), recent: ['add', 'sub'] }
    const o = { kinds: ['maths' as const], time: 15 as const }
    expect(makeQuestion('deep', b.seed, o, b.recent)).toEqual(makeQuestion('deep', b.seed, o, b.recent))
    expect(['add', 'sub']).not.toContain(makeQuestion('deep', b.seed, o, b.recent).maker)
  })
})

describe('someone leaving mid-question', () => {
  const nameOf = (id: string) => (id === BUDI ? 'Budi' : '')
  it('opens the race again when they held the buzzer, and keeps their name', () => {
    const s = leavers(takeBuzz(room(), BUDI, SEED, 3, present), SEED, 3, [ANA, CAL], nameOf)
    expect([s.buzzed, s.lockedOut]).toEqual([null, [BUDI]])
    expect(board(s).tries).toEqual([{ id: BUDI, name: 'Budi', right: false, late: true }])
    expect(board(s).reveal).toBeNull()
  })
  it('ends the question when only players who are out remain', () => {
    const s = { ...room(), lockedOut: [ANA] }
    expect(board(leavers(s, SEED, 3, [ANA], nameOf)).reveal).toEqual({ how: 'nobody' })
  })
  it('changes nothing while someone here can still buzz or answer', () => {
    const s = { ...room(), lockedOut: [ANA] }
    expect(leavers(s, SEED, 3, present, nameOf)).toBe(s)
    const held = takeBuzz(s, BUDI, SEED, 3, present)
    expect(leavers(held, SEED, 3, present, nameOf)).toBe(held)
  })
})
