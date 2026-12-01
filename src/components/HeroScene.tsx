import { useEffect, useRef } from 'react'
import { useReducedMotion } from '../hooks/usePreferences'
import { useSettings } from '../store/settings'

/**
 * The home hero's world, drawn by one small fragment shader with no library:
 * the polar-hour sky with the sun sitting on the horizon, a strip of sea surface
 * seen in perspective with the sun's glitter on it, and the light patterns below
 * the waterline. The CSS gradients underneath show the same scene until the first
 * frame lands, and stay if WebGL is unavailable.
 *
 * Budget: at most ~600k pixels per frame, ~30 fps, paused off screen and in hidden
 * tabs, one still frame when motion is reduced or the ambient ocean is off.
 */

const VERT = `attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}`

const FRAG = `
precision mediump float;
uniform vec2 uRes;      // canvas size, device px
uniform float uTime;
uniform float uHorizon; // from the top, device px
uniform float uWL;      // waterline from the top, device px
uniform float uDeep;    // where the lit water has faded out, device px
uniform float uSunX;    // 0..1
uniform float uLean;    // -1..1, pointer parallax
uniform vec3 uWater;    // the theme's water just below the surface

const vec3 SKY_TOP = vec3(0.043, 0.153, 0.200);
const vec3 SKY_MID = vec3(0.180, 0.392, 0.455);
const vec3 HAZE    = vec3(0.663, 0.827, 0.847);
const vec3 SUN     = vec3(0.961, 0.843, 0.612);
const vec3 SUN_HOT = vec3(1.000, 0.957, 0.860);
const vec3 SEA_FAR = vec3(0.420, 0.650, 0.690);
const vec3 SEA_NEAR= vec3(0.075, 0.420, 0.475);

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

void main(){
  float x = gl_FragCoord.x;
  float y = uRes.y - gl_FragCoord.y;
  float W = uRes.x;
  float sunX = (uSunX + uLean * 0.015) * W;
  float dx = x - sunX;
  vec3 col;
  float a = 1.0;

  if (y < uHorizon) {
    // Sky: cold ink at the top, haze, then a thin band of low sun on the horizon
    float t = y / uHorizon;
    col = mix(SKY_TOP, SKY_MID, smoothstep(0.0, 0.78, t));
    col = mix(col, HAZE, smoothstep(0.76, 1.0, t) * 0.85);
    float above = uHorizon - y;
    float band = exp(-above / (uRes.y * 0.022));
    col = mix(col, SUN, band * 0.75);
    // The sun itself, half set, with a short soft halo
    float r = length(vec2(dx, above)) / (uRes.y * 0.032);
    col = mix(col, SUN_HOT, smoothstep(1.05, 0.95, r));
    col += SUN * 0.22 * exp(-r * 0.9) * (1.0 - smoothstep(0.0, 1.0, t * 0.2));
  } else if (y < uWL) {
    // Sea surface in perspective: p = 0 at the horizon, 1 at the waterline cut
    float p = (y - uHorizon) / max(1.0, uWL - uHorizon);
    float z = 1.0 / (p * 0.92 + 0.08);
    float wx = (x - W * 0.5) / W * z * 6.0 + uLean * 0.4;
    float wz = z * 2.2;
    float t = uTime;
    float h = sin(wx * 2.1 + wz * 1.3 + t * 0.9) * 0.5
            + sin(wx * 4.7 - wz * 2.1 - t * 1.3) * 0.25
            + sin(wx * 9.3 + wz * 3.7 + t * 2.1) * 0.12;
    float fres = pow(1.0 - p, 2.2);
    col = mix(SEA_NEAR, SEA_FAR, fres);
    col = mix(col, HAZE, fres * 0.55);
    col += (h * 0.06) * (0.4 + p);
    // The sun's path: a column of glitter that widens toward the viewer
    float spread = W * (0.018 + p * 0.11);
    float path = exp(-(dx * dx) / (spread * spread));
    float glint = pow(max(0.0, h + 0.35 * sin(wx * 17.0 + t * 3.0)), 8.0);
    col += SUN_HOT * path * (0.25 * fres + glint * 0.9);
    // A crisp highlight right on the horizon line
    col = mix(col, SUN, exp(-(y - uHorizon) / 2.5) * 0.5);
  } else {
    // Under the surface: lit water fading into the page's own ocean
    float d = (y - uWL) / max(1.0, uDeep - uWL);
    float t = uTime * 0.6;
    vec2 q = vec2(x, y) / (uRes.y * 0.09);
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      q += vec2(sin(q.y * 1.3 + t + fi * 1.7), cos(q.x * 1.1 - t * 0.8 + fi * 2.3)) * 0.55;
    }
    float caustic = pow(1.0 - abs(sin(q.x) * sin(q.y)), 9.0);
    float rays = smoothstep(0.55, 1.0, sin((x + y * 0.42) / (uRes.y * 0.06) + sin(t * 0.3 + x / W * 3.0) * 1.4));
    float fade = 1.0 - smoothstep(0.0, 1.0, d);
    col = uWater + SUN_HOT * (caustic * 0.16 * (1.0 - d) + rays * 0.06) * fade;
    // A faint warm rim right under the surface, where the sun comes through
    col = mix(col, SUN, exp(-(y - uWL) / 6.0) * 0.18 * exp(-(dx * dx) / (W * W * 0.06)));
    a = pow(fade, 1.6);
  }

  // Dither so the long gradients never band
  col += (hash(gl_FragCoord.xy + uTime) - 0.5) / 255.0;
  gl_FragColor = vec4(col * a, a);
}
`

function compile(gl: WebGLRenderingContext, type: number, src: string) {
  const s = gl.createShader(type)!
  gl.shaderSource(s, src)
  gl.compileShader(s)
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader')
  return s
}

function cssColor(name: string): [number, number, number] {
  const probe = document.createElement('span')
  probe.style.color = `var(${name})`
  probe.style.display = 'none'
  document.body.appendChild(probe)
  const m = getComputedStyle(probe).color.match(/[\d.]+/g) ?? ['28', '135', '150']
  probe.remove()
  return [Number(m[0]) / 255, Number(m[1]) / 255, Number(m[2]) / 255]
}

interface HeroSceneProps {
  /** Element whose top marks the horizon, and whose bottom marks the waterline */
  surfaceRef: React.RefObject<HTMLElement | null>
}

export function HeroScene({ surfaceRef }: HeroSceneProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const reduced = useReducedMotion()
  const ambient = useSettings((s) => s.ambientOcean)
  const moving = ambient && !reduced

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'low-power' })
    if (!gl) return

    let program: WebGLProgram
    try {
      program = gl.createProgram()!
      gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERT))
      gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAG))
      gl.linkProgram(program)
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return
    } catch {
      return
    }
    gl.useProgram(program)
    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const loc = gl.getAttribLocation(program, 'p')
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)

    const u = (n: string) => gl.getUniformLocation(program, n)
    const uRes = u('uRes'), uTime = u('uTime'), uHorizon = u('uHorizon'), uWL = u('uWL')
    const uDeep = u('uDeep'), uSunX = u('uSunX'), uLean = u('uLean'), uWater = u('uWater')

    let scale = 1
    let lean = 0
    let leanTarget = 0
    let water = cssColor('--water-0')
    // The theme only changes the water colour, so follow it without rebuilding the scene
    const themeWatch = new MutationObserver(() => {
      water = cssColor('--water-0')
      if (!frame) draw(performance.now())
    })
    themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })

    const layout = () => {
      const box = canvas.getBoundingClientRect()
      const surface = surfaceRef.current?.getBoundingClientRect()
      if (!box.width || !surface) return
      const dpr = window.devicePixelRatio || 1
      scale = Math.min(dpr, Math.sqrt(600000 / (box.width * box.height)))
      canvas.width = Math.round(box.width * scale)
      canvas.height = Math.round(box.height * scale)
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.uniform2f(uRes, canvas.width, canvas.height)
      gl.uniform1f(uHorizon, (surface.top - box.top) * scale)
      gl.uniform1f(uWL, (surface.bottom - box.top) * scale)
      gl.uniform1f(uDeep, canvas.height)
      // The sun sets in the open water between the words and the berg
      gl.uniform1f(uSunX, box.width < 700 ? 0.2 : 0.47)
    }

    let frame = 0
    let visible = true
    let lastDraw = 0
    const start = performance.now()

    const draw = (now: number) => {
      lean += (leanTarget - lean) * 0.06
      gl.uniform1f(uTime, moving ? (now - start) / 1000 : 12)
      gl.uniform1f(uLean, lean)
      gl.uniform3f(uWater, water[0], water[1], water[2])
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      canvas.dataset.ready = ''
    }

    const loop = (now: number) => {
      frame = requestAnimationFrame(loop)
      if (now - lastDraw < 32) return // about 30 fps is plenty for water
      lastDraw = now
      draw(now)
    }
    const run = () => {
      if (frame || !moving || !visible || document.hidden) return
      frame = requestAnimationFrame(loop)
    }
    const stop = () => {
      cancelAnimationFrame(frame)
      frame = 0
    }

    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      if (visible) run()
      else stop()
    })
    io.observe(canvas)
    const ro = new ResizeObserver(() => {
      layout()
      if (!frame) draw(performance.now())
    })
    ro.observe(canvas)
    const onVisibility = () => (document.hidden ? stop() : run())
    document.addEventListener('visibilitychange', onVisibility)
    const onMove = (e: PointerEvent) => {
      leanTarget = (e.clientX / window.innerWidth) * 2 - 1
    }
    if (moving) window.addEventListener('pointermove', onMove, { passive: true })

    // Start once the page has painted, so the headline is never waiting on the GPU
    const idle = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 120))
    const cancelIdle = window.cancelIdleCallback ?? window.clearTimeout
    const handle = idle(() => {
      layout()
      draw(performance.now())
      run()
    })

    return () => {
      cancelIdle(handle)
      stop()
      io.disconnect()
      ro.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pointermove', onMove)
      themeWatch.disconnect()
      gl.deleteProgram(program)
      gl.deleteBuffer(buf)
    }
  }, [moving, surfaceRef])

  return <canvas ref={canvasRef} className="hero-scene" aria-hidden="true" />
}
