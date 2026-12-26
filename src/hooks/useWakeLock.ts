import { useEffect } from 'react'

/** Keeps the screen on while a match is running: memory games go a long time without a touch,
    and a host whose phone locks would stall the whole room. Browsers without it carry on as before */
export function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null
    let alive = true
    // The browser drops the lock whenever the page is hidden, so it is asked for again on return
    const ask = async () => {
      if (document.hidden) return
      try {
        const got = await navigator.wakeLock.request('screen')
        if (alive) lock = got
        else void got.release()
      } catch {
        // Refused, for example on low battery
      }
    }
    void ask()
    document.addEventListener('visibilitychange', ask)
    return () => {
      alive = false
      document.removeEventListener('visibilitychange', ask)
      void lock?.release()
    }
  }, [on])
}
