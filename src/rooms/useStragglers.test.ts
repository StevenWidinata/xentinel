import { describe, expect, it } from 'vitest'
import { stragglers } from './useStragglers'

const here = (...ids: string[]) => ids.map((id) => ({ id }))
const scores = { ana: 0, budi: 0, cita: 0 }

describe('stragglers', () => {
  it('waits while someone here has not answered', () => {
    expect(stragglers(here('ana', 'budi', 'cita'), scores, ['ana', 'budi'], ['ana', 'budi'])).toEqual({ missed: [], allIn: false })
  })
  it('stops waiting once the last one out has left', () => {
    expect(stragglers(here('ana', 'budi'), scores, ['ana', 'budi'], ['ana', 'budi']).allIn).toBe(true)
  })
  it('never waits for someone who only watches', () => {
    expect(stragglers(here('ana', 'budi', 'cita', 'dewi'), scores, ['ana', 'budi', 'cita'], []).allIn).toBe(true)
  })
  it('finds an answer the last host never marked, but not a watcher’s', () => {
    expect(stragglers(here('budi', 'cita'), scores, ['budi'], ['budi', 'cita', 'dewi']).missed).toEqual(['cita'])
  })
})
