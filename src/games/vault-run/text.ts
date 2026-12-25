import type { useT } from '../../i18n'
import { encipher, type Clue, type Lock } from './logic'

/* The words for each piece of a clue. Each phone uses its own language, ciphers included */

type T = ReturnType<typeof useT>

/** The symbol each dial has in linked sums */
export const SYMBOLS = ['▲', '●', '■', '◆'] as const

/** The digits as words, as they are enciphered */
export const digitWord = (n: number, t: T) => t('vault.digits').split(' ')[n]

export function clueText(clue: Clue, lock: Lock, t: T): string {
  const dial = (i: number) => i + 1
  const name = (i: number) => lock.names?.[i] ?? ''
  switch (clue.t) {
    case 'tried':
      return t('vault.clue.tried', { code: clue.code.join(' '), placed: clue.placed, moved: clue.moved })
    case 'times':
      return t(clue.k === 2 ? 'vault.clue.twice' : 'vault.clue.thrice', { a: dial(clue.a), b: dial(clue.b) })
    case 'more':
      return t('vault.clue.more', { a: dial(clue.a), b: dial(clue.b), k: clue.k })
    case 'sum':
      return t('vault.clue.sum', { a: dial(clue.a), b: dial(clue.b), n: clue.n })
    case 'total':
      return t('vault.clue.total', { n: clue.n })
    case 'odd':
    case 'even':
      return t(`vault.clue.${clue.t}`, { a: dial(clue.a) })
    case 'before':
      return t(clue.k === 0 ? 'vault.clue.beforeSame' : clue.k > 0 ? 'vault.clue.beforeMore' : 'vault.clue.beforeLess', { a: dial(clue.a), b: dial(clue.b), k: Math.abs(clue.k) })
    case 'word':
      return t('vault.clue.word', { a: dial(clue.a), word: encipher(digitWord(clue.digit, t), clue.key) })
    case 'key': {
      const { key } = clue
      if (key.how === 'mirror') return t('vault.clue.mirror')
      if (key.from !== undefined) return t(key.how === 'shift' ? 'vault.clue.shiftBefore' : 'vault.clue.creepBefore', { b: dial(key.from) })
      return t(key.how === 'shift' ? 'vault.clue.shift' : 'vault.clue.creep', { n: key.by })
    }
    case 'next':
    case 'left':
    case 'notNext':
      return t(`vault.clue.${clue.t}`, { a: name(clue.a), b: name(clue.b) })
    case 'apart':
      return t('vault.clue.apart', { a: name(clue.a), b: name(clue.b), k: clue.k })
    case 'notEnd':
      return t('vault.clue.notEnd', { a: name(clue.a) })
    case 'notAt':
      return t('vault.clue.notAt', { a: name(clue.a), at: clue.at + 1 })
    case 'series':
      return t('vault.clue.series', { a: dial(clue.a), terms: clue.terms.map((n) => n ?? '?').join(', ') })
    case 'eq':
      return `${clue.on.map((i) => SYMBOLS[i]).join(` ${clue.op} `)} = ${clue.n}`
  }
}

/** Time left as minutes and seconds */
export const clock = (ms: number) => {
  const s = Math.ceil(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
