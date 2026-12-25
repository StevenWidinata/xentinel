import type { TKey, useT } from '../../i18n'
import type { Kind, Part, Question, Step } from './logic'

/* The words Pip says for each step, and shows when there is no voice */

const PART: Record<Part, TKey> = {
  '1/2': 'echo.part.half',
  '1/3': 'echo.part.third',
  '2/3': 'echo.part.twoThirds',
  '1/4': 'echo.part.quarter',
  '3/4': 'echo.part.threeQuarters',
  '1/5': 'echo.part.fifth',
  '2/5': 'echo.part.twoFifths',
  '3/5': 'echo.part.threeFifths',
  '4/5': 'echo.part.fourFifths',
}

/** One step as Pip says it. Numbers stay as digits: a voice reads them in its own language */
export function phrase(step: Step, t: ReturnType<typeof useT>): string {
  if ('n' in step) return t(`echo.say.${step.op}`, { n: step.n })
  if ('part' in step) return t(PART[step.part])
  return t(`echo.say.${step.op}`)
}

export const phrases = (q: Question, t: ReturnType<typeof useT>) => q.steps.map((s) => phrase(s, t))

/** Each kind of maths as a sign, for the setup and the results */
export const MARK: Record<Kind, string> = { whole: '×÷', fractions: '½', powers: 'x²', roots: '√' }
