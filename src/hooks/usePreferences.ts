import { useEffect, useSyncExternalStore } from 'react'
import { useSettings } from '../store/settings'

export function useMediaQuery(query: string) {
  return useSyncExternalStore(
    (onChange) => {
      const mql = window.matchMedia(query)
      mql.addEventListener('change', onChange)
      return () => mql.removeEventListener('change', onChange)
    },
    () => window.matchMedia(query).matches,
    () => false,
  )
}

/** True when the person asked for less motion, in Settings or in their OS */
export function useReducedMotion() {
  const motion = useSettings((s) => s.motion)
  const osReduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  if (motion === 'reduced') return true
  if (motion === 'full') return false
  return osReduced
}

/** Writes the display settings onto <html> so CSS can follow them */
export function useApplyPreferences() {
  const theme = useSettings((s) => s.theme)
  const language = useSettings((s) => s.language)
  const textSize = useSettings((s) => s.textSize)
  const highContrast = useSettings((s) => s.highContrast)
  const prefersLight = useMediaQuery('(prefers-color-scheme: light)')
  const reduced = useReducedMotion()

  useEffect(() => {
    const root = document.documentElement
    const resolved = theme === 'system' ? (prefersLight ? 'ice' : 'deep') : theme
    root.dataset.theme = resolved
    root.lang = language
    root.dataset.text = textSize
    root.dataset.motion = reduced ? 'reduced' : 'full'
    if (highContrast) root.dataset.contrast = 'high'
    else delete root.dataset.contrast
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', resolved === 'ice' ? '#dcedef' : '#05242e')
  }, [theme, language, textSize, highContrast, prefersLight, reduced])
}
