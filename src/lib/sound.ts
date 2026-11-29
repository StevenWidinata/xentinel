import { useSettings } from '../store/settings'

export type Cue = 'tick' | 'go' | 'buzz' | 'correct' | 'wrong' | 'tap' | 'win'

let ctx: AudioContext | null = null

function audio() {
  if (typeof window === 'undefined' || !('AudioContext' in window)) return null
  ctx ??= new AudioContext()
  if (ctx.state === 'suspended') void ctx.resume()
  return ctx
}

/** Effects volume from Settings, 0 to 1, or 0 when muted */
function effectsGain() {
  const s = useSettings.getState()
  if (s.muted) return 0
  return (s.masterVolume / 100) * (s.effectsVolume / 100)
}

// Each cue is a few short notes: [frequency Hz, start s, length s, wave]
const CUES: Record<Cue, [number, number, number, OscillatorType][]> = {
  tap: [[880, 0, 0.05, 'sine']],
  tick: [[660, 0, 0.09, 'triangle']],
  go: [
    [784, 0, 0.12, 'triangle'],
    [1175, 0.1, 0.22, 'triangle'],
  ],
  buzz: [[196, 0, 0.18, 'square']],
  correct: [
    [880, 0, 0.1, 'sine'],
    [1320, 0.08, 0.16, 'sine'],
  ],
  wrong: [
    [220, 0, 0.14, 'sawtooth'],
    [185, 0.12, 0.2, 'sawtooth'],
  ],
  win: [
    [784, 0, 0.12, 'triangle'],
    [988, 0.12, 0.12, 'triangle'],
    [1175, 0.24, 0.12, 'triangle'],
    [1568, 0.36, 0.3, 'triangle'],
  ],
}

/** Plays a short synthesised cue. Silent when muted, and never throws */
export function play(cue: Cue) {
  const gain = effectsGain()
  if (gain <= 0) return
  try {
    const ac = audio()
    if (!ac) return
    const now = ac.currentTime
    for (const [freq, start, length, type] of CUES[cue]) {
      const osc = ac.createOscillator()
      const amp = ac.createGain()
      osc.type = type
      osc.frequency.value = freq
      const peak = gain * (type === 'square' || type === 'sawtooth' ? 0.08 : 0.2)
      amp.gain.setValueAtTime(0, now + start)
      amp.gain.linearRampToValueAtTime(peak, now + start + 0.01)
      amp.gain.exponentialRampToValueAtTime(0.0001, now + start + length)
      osc.connect(amp).connect(ac.destination)
      osc.start(now + start)
      osc.stop(now + start + length + 0.02)
    }
  } catch {
    // Audio is a nicety; a blocked or missing AudioContext must never break a game
  }
}

/** A short vibration on phones, when the player allows it */
export function buzzDevice(ms = 30) {
  if (!useSettings.getState().haptics) return
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(ms)
}
