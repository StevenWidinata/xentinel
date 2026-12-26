import { useEffect, useRef } from 'react'
import { useReducedMotion } from '../hooks/usePreferences'
import { useSettings } from '../store/settings'
import './OceanBackground.css'

const INTERACTIVE = 'a, button, input, select, textarea, label, summary, [role="button"], [role="slider"], [data-no-bubbles]'

interface Mote {
  x: number
  y: number
  r: number
  a: number
  vy: number
  phase: number
}

interface Bubble {
  x: number
  y: number
  r: number
  vy: number
  life: number
  drift: number
}

/**
 * The sea behind every page: a water column that darkens as you scroll deeper,
 * light falling from the surface, drifting marine snow, a shoal that passes now and then,
 * and bubbles wherever you tap open water.
 */
export function OceanBackground() {
  const rootRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const reduced = useReducedMotion()
  const ambient = useSettings((s) => s.ambientOcean)
  const alive = ambient && !reduced

  // Depth follows scroll: 0 at the top of the page, 1 at the bottom
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    let frame = 0
    const update = () => {
      frame = 0
      const max = document.documentElement.scrollHeight - window.innerHeight
      const depth = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0
      root.style.setProperty('--depth', depth.toFixed(3))
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    const observer = new ResizeObserver(onScroll)
    observer.observe(document.body)
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [])

  // Marine snow and tap bubbles on one canvas
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let width = 0
    let height = 0
    let motes: Mote[] = []
    const bubbles: Bubble[] = []
    let frame = 0
    let last = performance.now()

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5)
      width = window.innerWidth
      height = window.innerHeight
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const count = Math.round(Math.min(70, (width * height) / 22000))
      motes = Array.from({ length: count }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        r: 0.6 + Math.random() * 1.6,
        a: 0.12 + Math.random() * 0.35,
        vy: 4 + Math.random() * 10,
        phase: Math.random() * Math.PI * 2,
      }))
    }

    const draw = (now: number, moving: boolean) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      ctx.clearRect(0, 0, width, height)

      ctx.fillStyle = '#e8f6f6'
      for (const m of motes) {
        if (moving) {
          m.y -= m.vy * dt
          m.phase += dt * 0.6
          if (m.y < -4) {
            m.y = height + 4
            m.x = Math.random() * width
          }
        }
        ctx.globalAlpha = m.a
        ctx.beginPath()
        ctx.arc(m.x + Math.sin(m.phase) * 6, m.y, m.r, 0, Math.PI * 2)
        ctx.fill()
      }

      ctx.strokeStyle = '#e8f6f6'
      ctx.lineWidth = 1.25
      for (let i = bubbles.length - 1; i >= 0; i--) {
        const b = bubbles[i]
        b.life -= dt
        b.y -= b.vy * dt
        b.x += Math.sin((b.life + b.drift) * 6) * 0.4
        if (b.life <= 0) {
          bubbles.splice(i, 1)
          continue
        }
        ctx.globalAlpha = Math.min(1, b.life) * 0.7
        ctx.beginPath()
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2)
        ctx.stroke()
        ctx.globalAlpha *= 0.8
        ctx.beginPath()
        ctx.arc(b.x - b.r * 0.35, b.y - b.r * 0.35, b.r * 0.22, 0, Math.PI * 2)
        ctx.fillStyle = '#ffffff'
        ctx.fill()
        ctx.fillStyle = '#e8f6f6'
      }
      ctx.globalAlpha = 1
    }

    const loop = (now: number) => {
      frame = requestAnimationFrame(loop)
      // Slow drifting snow looks the same at 30 fps, and leaves phones the rest for the game
      if (now - last < 30) return
      draw(now, true)
    }

    const start = () => {
      if (frame || !alive || document.hidden) return
      last = performance.now()
      frame = requestAnimationFrame(loop)
    }
    const stop = () => {
      cancelAnimationFrame(frame)
      frame = 0
    }

    const onVisibility = () => (document.hidden ? stop() : start())

    // Tapping open water releases a few bubbles
    const onPointerDown = (e: PointerEvent) => {
      if (!alive || e.button !== 0) return
      const target = e.target as Element | null
      if (target?.closest(INTERACTIVE)) return
      const n = 5 + Math.floor(Math.random() * 4)
      for (let i = 0; i < n; i++) {
        bubbles.push({
          x: e.clientX + (Math.random() - 0.5) * 18,
          y: e.clientY + (Math.random() - 0.5) * 10,
          r: 2 + Math.random() * 6,
          vy: 50 + Math.random() * 70,
          life: 1.2 + Math.random() * 1.1,
          drift: Math.random() * 10,
        })
      }
      start()
    }

    resize()
    if (alive) start()
    else draw(performance.now(), false)

    window.addEventListener('resize', resize)
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pointerdown', onPointerDown, { passive: true })
    return () => {
      stop()
      window.removeEventListener('resize', resize)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pointerdown', onPointerDown)
    }
  }, [alive])

  return (
    <div ref={rootRef} className="ocean" data-alive={alive || undefined} aria-hidden="true">
      <div className="ocean-water" />
      <div className="ocean-shafts">
        <span />
        <span />
        <span />
        <span />
      </div>
      <svg className="ocean-shoal" viewBox="0 0 220 90">
        {SHOAL.map(([x, y, s], i) => (
          <g key={i} transform={`translate(${x} ${y}) scale(${s})`}>
            <path
              className="ocean-fish"
              style={{ animationDelay: `${-i * 0.37}s` }}
              d="M0 6c6-6 16-7 24-1l6-5v12l-6-5c-8 6-18 5-24-1Z"
            />
          </g>
        ))}
      </svg>
      <canvas ref={canvasRef} className="ocean-snow" />
      <div className="ocean-abyss" />
    </div>
  )
}

const SHOAL: [number, number, number][] = [
  [0, 30, 1],
  [34, 16, 0.85],
  [40, 46, 0.9],
  [72, 28, 1.05],
  [96, 8, 0.8],
  [104, 52, 0.95],
  [136, 24, 0.85],
  [150, 64, 0.75],
  [176, 40, 0.9],
]
