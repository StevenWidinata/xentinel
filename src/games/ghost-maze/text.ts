import { useCallback } from 'react'
import { useT } from '../../i18n'

/** "No bumps", "1 bump", "4 bumps" */
export function useBumpText() {
  const t = useT()
  return useCallback((n: number) => (n === 0 ? t('maze.bumpsNone') : n === 1 ? t('maze.bumpsOne') : t('maze.bumps', { n })), [t])
}
