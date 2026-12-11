import { describe, expect, it } from 'vitest'
import { LIVES, QUESTIONS_PER_SCENE, makeQuestions, makeScene } from './logic'
import { answerSchema, begin, boardSchema, firstBoard, leave, nextScene, take, type Board } from './room'

const scene = makeScene('mid', 77)
const qs = makeQuestions(scene, 77)
// Ids shaped like real ones: twelve letters and digits
const [ana, budi, cita] = ['ana000000001', 'budi00000002', 'cita00000003']
const order = [ana, budi, cita]
const zero = { [ana]: 0, [budi]: 0, [cita]: 0 }
const asking = (): Board => begin(firstBoard(), order)
/** A wrong choice for a question */
const wrong = (i: number) => (qs[i].answer + 1) % 4

describe('what travels through a room', () => {
  it('starts every match studying, on a fresh, readable board', () => {
    const b = firstBoard()
    expect(boardSchema.safeParse(b).success).toBe(true)
    expect([b.stage, b.play, b.step, b.last, b.over]).toEqual(['study', null, 0, null, false])
  })
  it('takes an answer for a turn, or a clock that ran out, and nothing else', () => {
    expect(answerSchema.safeParse({ round: 1, seed: 77, step: 0, choice: 2 }).success).toBe(true)
    expect(answerSchema.safeParse({ round: 1, seed: 77, step: 0, choice: null }).success).toBe(true)
    expect(answerSchema.safeParse({ round: 1, seed: 77, step: 0, choice: 4 }).success).toBe(false)
    expect(answerSchema.safeParse({ round: 1, seed: 77, step: -1, choice: 1 }).success).toBe(false)
  })
})

describe('the host moving the match on', () => {
  it('begins the turns when the study ends, everyone on full lives, the first seat first', () => {
    const b = asking()
    expect(b.stage).toBe('ask')
    expect(b.play?.turn).toBe(ana)
    expect(Object.values(b.play!.lives)).toEqual([LIVES, LIVES, LIVES])
    expect(boardSchema.safeParse(b).success).toBe(true)
  })

  it('takes an answer only from the player whose turn it is, for that turn', () => {
    const b = asking()
    expect(take(b, zero, qs, budi, 0, qs[0].answer)).toBeNull()
    expect(take(b, zero, qs, ana, 1, qs[0].answer)).toBeNull()
    expect(take({ ...b, stage: 'study' }, zero, qs, ana, 0, qs[0].answer)).toBeNull()
    expect(take(b, zero, qs, ana, 0, 7)).toBeNull()
  })

  it('moves a right answer on and says how it went', () => {
    const r = take(asking(), zero, qs, ana, 0, qs[0].answer)!
    expect([r.board.play?.turn, r.board.play?.q, r.board.step]).toEqual([budi, 1, 1])
    expect(r.board.last).toEqual({ who: ana, choice: qs[0].answer, kind: 'right', out: false, q: 0, answer: qs[0].answer })
    expect(boardSchema.safeParse(r.board).success).toBe(true)
  })

  it('passes a miss on with the choice crossed out', () => {
    const r = take(asking(), zero, qs, ana, 0, wrong(0))!
    expect([r.board.play?.turn, r.board.play?.q, r.board.play?.crossed, r.board.play?.lives[ana]]).toEqual([budi, 0, [wrong(0)], LIVES - 1])
    expect(r.board.last?.kind).toBe('miss')
  })

  it('scores a point for everyone standing at a knockout, and stops once two stand', () => {
    let b = asking()
    b = { ...b, play: { ...b.play!, lives: { [ana]: 1, [budi]: 2, [cita]: 2 } } }
    const r = take(b, zero, qs, ana, 0, null)!
    expect(r.board.last).toMatchObject({ who: ana, choice: null, out: true })
    expect(r.scores).toEqual({ [ana]: 0, [budi]: 1, [cita]: 1 })
    expect([r.board.stage, r.board.over]).toEqual(['review', true])
  })

  it('shows the harbour again once the scene’s questions are done, and the next scene goes on from the same turn', () => {
    let b = asking()
    let scores: Record<string, number> = zero
    for (let i = 0; i < QUESTIONS_PER_SCENE; i++) {
      const r = take(b, scores, qs, b.play!.turn, b.step, qs[i].answer)!
      b = r.board
      scores = r.scores
    }
    expect([b.stage, b.over, b.play?.q]).toEqual(['review', false, QUESTIONS_PER_SCENE])
    const n = nextScene(b)
    expect([n.stage, n.play?.q, n.play?.crossed, n.step, n.last]).toEqual(['study', 0, [], 0, null])
    expect(n.play?.turn).toBe(b.play?.turn)
    expect(n.seed).not.toBe(b.seed)
    expect(begin(n, ['someone', 'else']).play).toEqual(n.play)
  })

  it('takes out a player who left, scoring the knockout, and passes their turn on with a fresh clock', () => {
    const b = asking()
    const r = leave(b, zero, [budi, cita])
    expect(r.board.play?.lives[ana]).toBe(0)
    expect(r.board.play?.turn).toBe(budi)
    expect(r.board.step).toBe(1)
    expect(r.scores).toEqual({ [ana]: 0, [budi]: 1, [cita]: 1 })
    expect(r.board.over).toBe(true)
    expect(leave(b, zero, order)).toEqual({ board: b, scores: zero })
  })
})
