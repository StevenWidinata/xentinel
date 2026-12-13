import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'

export type Language = 'en' | 'id'
export type ThemeChoice = 'deep' | 'ice' | 'system'
export type MotionChoice = 'system' | 'full' | 'reduced'
export type TextSize = 'sm' | 'md' | 'lg'
export type Depth = 'shallow' | 'mid' | 'deep'

export interface Settings {
  // Language and display
  language: Language
  theme: ThemeChoice
  textSize: TextSize
  highContrast: boolean
  motion: MotionChoice
  ambientOcean: boolean

  // Audio, 0 to 100
  muted: boolean
  masterVolume: number
  musicVolume: number
  effectsVolume: number
  voiceVolume: number

  // Gameplay
  defaultDepth: Depth
  showTimer: boolean
  countdown: boolean
  hints: boolean
  confirmQuit: boolean
  haptics: boolean
  colorAssist: boolean

  // You, as rooms and your own results show you
  playerName: string
  playerScarf: string
}

export const SCARF_COLORS = ['#d42b34', '#1c6fb0', '#2e8b6a', '#c9761a', '#7a4fb3', '#3f4a56'] as const

function detectLanguage(): Language {
  if (typeof navigator === 'undefined') return 'en'
  const langs = navigator.languages?.length ? navigator.languages : [navigator.language]
  return langs.some((l) => l?.toLowerCase().startsWith('id')) ? 'id' : 'en'
}

export const DEFAULT_SETTINGS: Settings = {
  language: detectLanguage(),
  theme: 'deep',
  textSize: 'md',
  highContrast: false,
  motion: 'system',
  ambientOcean: true,

  muted: false,
  masterVolume: 80,
  musicVolume: 50,
  effectsVolume: 70,
  voiceVolume: 80,

  defaultDepth: 'shallow',
  showTimer: true,
  countdown: true,
  hints: true,
  confirmQuit: true,
  haptics: true,
  colorAssist: false,

  playerName: '',
  playerScarf: SCARF_COLORS[0],
}

interface SettingsStore extends Settings {
  set: <K extends keyof Settings>(key: K, value: Settings[K]) => void
  reset: () => void
}

export const useSettings = create<SettingsStore>()(
  persist(
    (set) => ({
      ...DEFAULT_SETTINGS,
      set: (key, value) => set({ [key]: value } as Partial<Settings>),
      reset: () => set({ ...DEFAULT_SETTINGS }),
    }),
    {
      name: 'xentinel-settings',
      version: 2,
      storage: createJSONStorage(() => localStorage),
      // Version 2 starts everyone on Shallow: Mid had been the default, so a saved Mid
      // from before is almost always the old default rather than a choice
      migrate: (persisted, version) => {
        const saved = (persisted ?? {}) as Partial<Settings>
        return (version < 2 && saved.defaultDepth === 'mid' ? { ...saved, defaultDepth: 'shallow' } : saved) as SettingsStore
      },
      partialize: ({ set: _set, reset: _reset, ...rest }) => rest,
      // Anything saved by an older or edited copy is merged over the defaults,
      // so a missing or malformed key never breaks the app
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<Settings>
        const next = { ...current }
        for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
          const value = saved[key]
          if (value !== undefined && typeof value === typeof DEFAULT_SETTINGS[key]) {
            ;(next as Record<string, unknown>)[key] = value
          }
        }
        return next
      },
    },
  ),
)
