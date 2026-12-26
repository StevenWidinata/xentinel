import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import type { Depth } from './settings'

type Best = Record<string, Partial<Record<Depth, number>>>

interface ScoresStore {
  best: Best
  /** Saves the score if it beats the best for that game and depth. Returns true on a new best */
  submit: (slug: string, depth: Depth, score: number) => boolean
  clear: () => void
}

export const useScores = create<ScoresStore>()(
  persist(
    (set, get) => ({
      best: {},
      submit: (slug, depth, score) => {
        const current = get().best[slug]?.[depth]
        // Scoring nothing isn't a best worth cheering, even the first time
        if (score <= 0 || (current !== undefined && current >= score)) return false
        set((s) => ({ best: { ...s.best, [slug]: { ...s.best[slug], [depth]: score } } }))
        return true
      },
      clear: () => set({ best: {} }),
    }),
    {
      name: 'xentinel-scores',
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: ({ best }) => ({ best }),
      merge: (persisted, current) => {
        const best = (persisted as { best?: unknown } | undefined)?.best
        if (!best || typeof best !== 'object') return current
        // Keep only finite numbers under known depths
        const clean: Best = {}
        for (const [slug, byDepth] of Object.entries(best as Record<string, unknown>)) {
          if (!byDepth || typeof byDepth !== 'object') continue
          for (const d of ['shallow', 'mid', 'deep'] as const) {
            const v = (byDepth as Record<string, unknown>)[d]
            if (typeof v === 'number' && Number.isFinite(v)) (clean[slug] ??= {})[d] = v
          }
        }
        return { ...current, best: clean }
      },
    },
  ),
)

export const countBest = (best: Best) => Object.values(best).reduce((n, d) => n + Object.keys(d).length, 0)
