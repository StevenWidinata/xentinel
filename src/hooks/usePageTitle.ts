import { useEffect } from 'react'

/** Sets the tab title, so screen readers and browser history name the page that is open */
export function usePageTitle(title: string | undefined) {
  useEffect(() => {
    document.title = title ? `${title}, Xentinel` : 'Xentinel, brain battles with Pip'
  }, [title])
}
