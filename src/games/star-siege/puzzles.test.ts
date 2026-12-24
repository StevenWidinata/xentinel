import { describe, expect, it } from 'vitest'
import type { Depth } from '../../store/settings'
import { PUZZLE_KINDS, THINGS, WEIGHTS, makePuzzle, type Choice, type Fact, type Puzzle, type PuzzleKind, type Tile } from './puzzles'

/* Every puzzle is solved here from what it shows alone, by trying everything, never by asking its maker */

const DEPTHS: Depth[] = ['shallow', 'mid', 'deep']
const SEEDS = Array.from({ length: 150 }, (_, i) => (i * 2654435761 + 9) >>> 0)
type Of<K extends PuzzleKind> = Extract<Puzzle, { kind: K }>

/** Every arrangement of a list */
const shuffles = <T,>(xs: T[]): T[][] => (xs.length ? xs.flatMap((x, i) => shuffles([...xs.slice(0, i), ...xs.slice(i + 1)]).map((r) => [x, ...r])) : [[]])

/** All the answers a puzzle allows, whatever its choices say */
const SOLVE: { [K in PuzzleKind]: (p: Of<K>) => Choice['v'][] } = {
  seats: (p) => {
    const fits = shuffles(p.people).filter((row) => {
      const at = (x: string) => row.findIndex((y) => y === x)
      const n = row.length
      return p.clues.every((c) => {
        if (c.c === 'left') return at(c.a) < at(c.b)
        if (c.c === 'next') return Math.abs(at(c.a) - at(c.b)) === 1
        if (c.c === 'apart') return Math.abs(at(c.a) - at(c.b)) > 1
        if (c.c === 'end') return [0, n - 1].includes(at(c.a))
        if (c.c === 'inner') return ![0, n - 1].includes(at(c.a))
        return at(c.a) !== c.seat
      })
    })
    return fits.map((row) => row[p.seat])
  },
  suspects: (p) =>
    p.said
      .map((x) => x.who)
      .filter((guilty) => {
        const honest = p.said.filter(({ said }) => (said.s === 'was' ? guilty === said.x : said.s === 'wasNot' ? guilty !== said.x : [said.x, said.y].includes(guilty)))
        return honest.length === p.truths
      }),
  scales: (p) => {
    // Every set of weights up to 12 pebbles that keeps all the scales level
    const items = WEIGHTS.filter((w) => p.balances.some((b) => b.left[w] || b.right[w]))
    let sets: Record<string, number>[] = [{ pebble: 1 }]
    for (const w of items.filter((x) => x !== 'pebble')) sets = sets.flatMap((s) => Array.from({ length: 12 }, (_, i) => ({ ...s, [w]: i + 1 })))
    const load = (pan: Partial<Record<string, number>>, s: Record<string, number>) => Object.entries(pan).reduce((a, [w, k]) => a + k! * s[w], 0)
    return sets.filter((s) => p.balances.every((b) => load(b.left, s) === load(b.right, s))).map((s) => s[p.item])
  },
  lock: (p) => {
    const n = p.guesses[0].code.length
    const out: number[][] = []
    for (let k = 0; k < 10 ** n; k++) {
      const c = String(k).padStart(n, '0').split('').map(Number)
      if (new Set(c).size < n || c.some((x) => x < 1 || x > p.top)) continue
      const ok = p.guesses.every((g) => {
        const placed = g.code.filter((x, i) => c[i] === x).length
        const known = g.code.filter((x) => c.includes(x)).length
        return placed === g.placed && known - placed === g.moved
      })
      if (ok) out.push(c)
    }
    return out
  },
  must: (p) => {
    const worlds = Array.from({ length: 2 ** THINGS.length }, (_, k) => (f: Fact) => Boolean((k >> THINGS.indexOf(f.thing)) & 1) === f.on).filter(
      (is) => is(p.fact) && p.rules.every((r) => !is(r.if) || is(r.then)),
    )
    expect(worlds.length).toBeGreaterThan(0)
    // Of the four offered, those true in every world that fits
    return p.choices.map((c) => c.v as Fact).filter((f) => worlds.every((is) => is(f)))
  },
  tiles: (p) => {
    // For each feature, every pattern that explains the eight tiles shown, and what it puts in the ninth
    const lanes = [(r: number) => r, (_: number, c: number) => c, (r: number, c: number) => (c - r + 3) % 3, (r: number, c: number) => (r + c) % 3]
    const last = (f: keyof Tile) => {
      const found = new Set<Tile[keyof Tile]>()
      for (const lane of lanes) {
        const seen = new Map<number, Tile[keyof Tile]>()
        const fits = p.tiles.every((t, i) => {
          const k = lane(Math.floor(i / 3), i % 3)
          if (!seen.has(k)) seen.set(k, t[f])
          return seen.get(k) === t[f]
        })
        if (fits) found.add(seen.get(lane(2, 2))!)
      }
      return [...found]
    }
    return last('shape').flatMap((shape) => last('count').flatMap((count) => last('fill').map((fill) => ({ shape, count, fill }) as Tile)))
  },
}

const solve = (p: Puzzle) => (SOLVE[p.kind] as (p: Puzzle) => Choice['v'][])(p)

for (const kind of PUZZLE_KINDS)
  describe(kind, () => {
    for (const depth of DEPTHS)
      it(`${depth}: one answer from what is shown, and it is the one marked`, () => {
        const wrong: string[] = []
        for (const seed of SEEDS) {
          const p = makePuzzle(depth, kind, seed)
          const answers = solve(p)
          if (answers.length !== 1 || JSON.stringify(answers[0]) !== JSON.stringify(p.choices[p.answer].v)) wrong.push(`${seed}: ${JSON.stringify(answers)}`)
          if (new Set(p.choices.map((c) => JSON.stringify(c.v))).size !== 4) wrong.push(`${seed}: choices`)
        }
        expect(wrong).toEqual([])
      })

    it('is the same on every phone, and different from seed to seed', () => {
      for (const depth of DEPTHS) {
        const dealt = SEEDS.map((s) => JSON.stringify(makePuzzle(depth, kind, s)))
        expect(JSON.stringify(makePuzzle(depth, kind, SEEDS[3]))).toBe(dealt[3])
        // Four in five different means hundreds to deal from, for a match that needs three of a kind at most
        expect(new Set(dealt).size).toBeGreaterThan(SEEDS.length * 0.8)
      }
    })

    it('puts the right answer in every place often enough', () => {
      const places = [0, 0, 0, 0]
      for (const depth of DEPTHS) for (const seed of SEEDS) places[makePuzzle(depth, kind, seed).answer]++
      for (const n of places) expect(n / (SEEDS.length * 3)).toBeGreaterThan(0.12)
    })
  })

describe('fair and worth solving', () => {
  const each = <K extends PuzzleKind>(kind: K, check: (p: Of<K>, depth: Depth) => boolean) => {
    for (const depth of DEPTHS) for (const s of SEEDS) if (!check(makePuzzle(depth, kind, s) as Of<K>, depth)) throw new Error(`${kind} ${depth} ${s}`)
  }

  it('no clue is idle: leaving any one out opens the puzzle up', () => {
    each('seats', (p) => p.clues.every((c) => solve({ ...p, clues: p.clues.filter((x) => x !== c) }).length > 1))
    each('lock', (p) => p.guesses.every((g) => p.guesses.length === 1 || solve({ ...p, guesses: p.guesses.filter((x) => x !== g) }).length > 1))
  })
  it('no scale shows the answer outright', () => {
    each('scales', (p) => p.balances.every((b) => {
      const on = Object.keys({ ...b.left, ...b.right })
      return !(on.includes(p.item) && on.every((w) => w === p.item || w === 'pebble'))
    }))
  })
  it('nobody accuses themselves', () => {
    each('suspects', (p) => p.said.every(({ who, said }) => said.s === 'wasNot' || (said.x !== who && !(said.s === 'either' && said.y === who))))
  })
  it('what must be true is never simply told', () => {
    each('must', (p) => {
      const f = p.choices[p.answer].v as Fact
      return f.thing !== p.fact.thing && !p.rules.some((r) => r.if.thing === p.fact.thing && r.if.on === p.fact.on && r.then.thing === f.thing)
    })
  })
  it('no tile stands out: every feature shows evenly among the choices', () => {
    each('tiles', (p) => {
      const ts = p.choices.map((c) => c.v as Tile)
      return (['shape', 'count', 'fill'] as const).every((f) => ts.every((t) => ts.filter((x) => x[f] === t[f]).length % 2 === 0))
    })
  })
})
