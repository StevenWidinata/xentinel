import { useSyncExternalStore } from 'react'
import { useSettings, type Language } from '../store/settings'

/*
  Pip's voice: the speech built into the browser. Not every phone has a voice for every
  language, and some block it, so whoever uses this must also be able to show the words.
*/

const synth = () => (typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window ? window.speechSynthesis : null)

/** Set once the browser has refused or ignored a line, so the rest of the visit shows words */
let broken = false
const listeners = new Set<() => void>()
const changed = () => listeners.forEach((l) => l())

/** The voice for a language: one on the device if there is one, since the others need a connection */
function voiceFor(language: Language): SpeechSynthesisVoice | null {
  // Older Android phones call Indonesian "in" and write tags with an underscore
  const tags = language === 'id' ? ['id', 'in'] : [language]
  const fits = (synth()?.getVoices() ?? []).filter((v) => tags.includes(v.lang.toLowerCase().split(/[-_]/)[0]))
  return fits.find((v) => v.localService && v.default) ?? fits.find((v) => v.localService) ?? fits[0] ?? null
}

/** Voice volume from Settings, 0 to 1, or 0 when muted */
const loudness = (s: { muted: boolean; masterVolume: number; voiceVolume: number }) => (s.muted ? 0 : (s.masterVolume / 100) * (s.voiceVolume / 100))

function subscribe(onChange: () => void) {
  const s = synth()
  listeners.add(onChange)
  // Browsers load their voices late and then say so
  s?.addEventListener?.('voiceschanged', onChange)
  return () => {
    listeners.delete(onChange)
    s?.removeEventListener?.('voiceschanged', onChange)
  }
}

/** Whether Pip can be heard right now: on, muted, or with no voice for the language */
export type VoiceState = 'on' | 'muted' | 'none'

export function useVoice(): VoiceState {
  const language = useSettings((s) => s.language)
  const silent = useSettings((s) => loudness(s) === 0)
  const has = useSyncExternalStore(
    subscribe,
    () => !broken && voiceFor(language) !== null,
    () => false,
  )
  return silent ? 'muted' : has ? 'on' : 'none'
}

/** Lines still being said. Chrome drops the events of one that nothing holds on to */
const saying = new Set<SpeechSynthesisUtterance>()
/** How long a line may take to start before the voice counts as broken */
const START_MS = 1500

/** Says a line after any still being said. Does nothing when there is no voice or no sound */
export function speak(text: string, rate = 1) {
  const s = synth()
  const settings = useSettings.getState()
  const voice = voiceFor(settings.language)
  const volume = loudness(settings)
  if (!s || !voice || broken || volume === 0) return
  const line = new SpeechSynthesisUtterance(text)
  line.voice = voice
  line.lang = voice.lang.replace('_', '-')
  line.rate = rate
  line.volume = volume
  const fail = () => {
    broken = true
    hush()
    changed()
  }
  // A line waiting behind another starts late for a good reason
  const timer = saying.size === 0 ? window.setTimeout(fail, START_MS) : 0
  const done = () => {
    window.clearTimeout(timer)
    saying.delete(line)
  }
  line.onstart = () => window.clearTimeout(timer)
  line.onend = done
  line.onerror = (e) => {
    const ours = saying.has(line)
    done()
    if (ours && e.error !== 'canceled' && e.error !== 'interrupted') fail()
  }
  stops.set(line, done)
  saying.add(line)
  s.speak(line)
}
const stops = new WeakMap<SpeechSynthesisUtterance, () => void>()

/** Stops at once, and forgets anything waiting to be said */
export function hush() {
  if (saying.size === 0) return
  for (const line of saying) stops.get(line)?.()
  synth()?.cancel()
}

export const isSaying = () => saying.size > 0

/*
  iPhones only let a page speak once it has spoken inside a tap. The first tap after this
  file loads says nothing, silently, which is enough.
*/
if (synth())
  window.addEventListener(
    'click',
    () => {
      const line = new SpeechSynthesisUtterance('')
      line.volume = 0
      synth()?.speak(line)
    },
    { once: true, capture: true },
  )
