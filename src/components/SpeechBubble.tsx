import { useEffect, useState, type ReactNode } from 'react'
import { useReducedMotion } from '../hooks/usePreferences'
import './SpeechBubble.css'

interface SpeechBubbleProps {
  /** What Pip says right now */
  line: string
  /** Changes whenever Pip says something new, even the same words again */
  lineKey: string | number
  /** Which edge the tail points out of, toward Pip */
  tail?: 'right' | 'left' | 'down'
  children?: ReactNode
  className?: string
}

/**
 * Pip's speech bubble, the one signature detail of the brand: wherever Pip speaks,
 * it is in one of these. The line types in at reading speed while its full width is
 * already reserved, so nothing around it moves. Screen readers get the line from
 * the page's own live region, not from here, so chatter never interrupts them.
 */
export function SpeechBubble({ line, lineKey, tail = 'right', children, className }: SpeechBubbleProps) {
  const reduced = useReducedMotion()
  // How far the current line has typed; a new key starts it over from nothing
  const [progress, setProgress] = useState({ key: lineKey, n: 0 })
  if (progress.key !== lineKey) setProgress({ key: lineKey, n: 0 })
  const typed = reduced ? line.length : Math.min(progress.key === lineKey ? progress.n : 0, line.length)

  useEffect(() => {
    if (reduced) return
    const id = window.setInterval(() => {
      setProgress((p) => (p.key === lineKey ? { key: lineKey, n: p.n + 2 } : p))
    }, 22)
    const stop = window.setTimeout(() => window.clearInterval(id), 22 * (line.length / 2 + 2))
    return () => {
      window.clearInterval(id)
      window.clearTimeout(stop)
    }
  }, [line, lineKey, reduced])

  return (
    <div className={`speech ${className ?? ''}`} data-tail={tail}>
      <p className="speech-line" aria-hidden="true">
        <span key={lineKey}>{line.slice(0, typed)}</span>
        <span className="speech-rest">{line.slice(typed)}</span>
      </p>
      {children}
    </div>
  )
}
