import { describe, expect, it } from 'vitest'
import type { Depth } from '../../store/settings'
import {
  BLINK,
  DEFAULT_OPTIONS,
  FLICKER_CHOICES,
  GRID_CHOICES,
  RANGE,
  bands,
  flickerCount,
  makeField,
  pointsFor,
  readFieldOptions,
  roomPoints,
  showing,
  writeFieldOptions,
  type FieldOptions,
} from './logic'

const DEPTHS: Depth[] = ['shallow', 'mid', 'deep']
const SEEDS = Array.from({ length: 20 }, (_, i) => (i * 2654435761 + 99) >>> 0)

describe('options', () => {
  it('defaults to a 4 × 4 grid, half of it blinking, for 60 seconds', () => {
    expect(readFieldOptions(undefined)).toEqual(DEFAULT_OPTIONS)
    expect(DEFAULT_OPTIONS).toEqual({ size: 4, flicker: 'half', time: 60 })
  })
  it('reads its own choices back and drops anything else', () => {
    const o: FieldOptions = { size: 5, flicker: 'all', time: 90 }
    expect(readFieldOptions(writeFieldOptions(o))).toEqual(o)
    expect(readFieldOptions({ size: '6', flicker: 'most', time: '75' })).toEqual(DEFAULT_OPTIONS)
    expect(readFieldOptions({ size: '', flicker: null, time: null })).toEqual(DEFAULT_OPTIONS)
  })
})

describe('dealing a grid', () => {
  it('is the same for the same seed and choices, on every phone', () => {
    const o: FieldOptions = { size: 4, flicker: 'half', time: 60 }
    expect(makeField('mid', 42, o)).toEqual(makeField('mid', 42, o))
    expect(makeField('mid', 42, o)).not.toEqual(makeField('mid', 43, o))
  })

  for (const depth of DEPTHS) {
    for (const size of GRID_CHOICES) {
      for (const flicker of FLICKER_CHOICES) {
        it(`deals ${size} × ${size} at ${depth}, ${flicker} blinking`, () => {
          for (const seed of SEEDS) {
            const f = makeField(depth, seed, { size, flicker, time: 60 })
            const [lo, hi] = RANGE[depth]
            expect(f.numbers).toHaveLength(size * size)
            expect(f.numbers.every((n) => Number.isInteger(n) && n >= lo && n <= hi)).toBe(true)
            expect(f.total).toBe(f.numbers.reduce((a, b) => a + b, 0))

            // As many cells blink as the choice says, each on a beat in the depth's range, starting inside it
            const cells = Object.keys(f.blinks).map(Number)
            expect(cells).toHaveLength(flickerCount(size, flicker))
            expect(cells.every((c) => c >= 0 && c < size * size)).toBe(true)
            const { beat } = BLINK[depth]
            for (const b of Object.values(f.blinks)) {
              expect(b.beat).toBeGreaterThanOrEqual(beat[0])
              expect(b.beat).toBeLessThanOrEqual(beat[1])
              expect(b.offset).toBeGreaterThanOrEqual(0)
              expect(b.offset).toBeLessThan(b.beat)
            }
          }
        })
      }
    }
  }

  it('makes a quarter, half or all of the grid blink, and never none', () => {
    expect(flickerCount(3, 'quarter')).toBe(2)
    expect(flickerCount(4, 'quarter')).toBe(4)
    expect(flickerCount(4, 'half')).toBe(8)
    expect(flickerCount(5, 'half')).toBe(13)
    expect(flickerCount(5, 'all')).toBe(25)
  })
})

describe('blinking', () => {
  const f = makeField('mid', 7, { size: 4, flicker: 'half', time: 60 })
  const steady = Array.from({ length: 16 }, (_, i) => i).find((c) => !f.blinks[c])!
  const blinking = Number(Object.keys(f.blinks)[0])

  it('keeps steady numbers up the whole time', () => {
    for (let ms = 0; ms < 60000; ms += 137) expect(showing(f, 'mid', steady, ms)).toBe(true)
  })
  it('shows a blinking number for the depth’s share of every beat', () => {
    for (const depth of DEPTHS) {
      const g = makeField(depth, 11, { size: 5, flicker: 'all', time: 60 })
      for (const [cell, b] of Object.entries(g.blinks)) {
        let up = 0
        for (let ms = 0; ms < b.beat; ms++) if (showing(g, depth, Number(cell), ms)) up++
        expect(Math.abs(up / b.beat - BLINK[depth].on)).toBeLessThan(0.01)
      }
    }
  })
  it('repeats every beat, and starts each number at its own point', () => {
    const b = f.blinks[blinking]
    for (let ms = 0; ms < 3000; ms += 50) expect(showing(f, 'mid', blinking, ms)).toBe(showing(f, 'mid', blinking, ms + b.beat * 3))
    const starts = Object.keys(f.blinks).map((c) => f.blinks[Number(c)].offset)
    expect(new Set(starts).size).toBeGreaterThan(1)
  })
  it('never flashes three times a second or more', () => {
    for (const depth of DEPTHS) expect(1000 / BLINK[depth].beat[0]).toBeLessThan(3)
  })
})

describe('scoring', () => {
  it('scales the near bands to the total, never below 1', () => {
    expect(bands(880)).toEqual({ near: 17, far: 44 })
    expect(bands(270)).toEqual({ near: 5, far: 13 })
    expect(bands(20)).toEqual({ near: 1, far: 1 })
  })
  it('scores by how close the total lands', () => {
    expect(pointsFor(880, 880)).toBe(10)
    expect(pointsFor(897, 880)).toBe(7)
    expect(pointsFor(863, 880)).toBe(7)
    expect(pointsFor(898, 880)).toBe(5)
    expect(pointsFor(924, 880)).toBe(5)
    expect(pointsFor(925, 880)).toBe(0)
    expect(pointsFor(null, 880)).toBe(0)
  })
  it('adds up to 3 in a room for a quick exact total, and nothing for speed otherwise', () => {
    expect(roomPoints(880, 880, 0, 60000)).toBe(13)
    expect(roomPoints(880, 880, 30000, 60000)).toBe(12)
    expect(roomPoints(880, 880, 61500, 60000)).toBe(10)
    expect(roomPoints(890, 880, 0, 60000)).toBe(7)
    expect(roomPoints(null, 880, 0, 60000)).toBe(0)
  })
})
