import { useCallback } from 'react'
import { useSettings, type Language } from '../store/settings'
import { en, type Dict } from './en'
import { id } from './id'

const dictionaries: Record<Language, Dict> = { en, id }

type Path<T, P extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Path<T[K], `${P}${K}.`>
}[keyof T & string]

export type TKey = Path<Dict>

function lookup(dict: Dict, key: string): string {
  let node: unknown = dict
  for (const part of key.split('.')) {
    node = (node as Record<string, unknown> | undefined)?.[part]
  }
  return typeof node === 'string' ? node : key
}

/** Returns t(key, vars) for the language picked in Settings */
export function useT() {
  const language = useSettings((s) => s.language)
  return useCallback(
    (key: TKey, vars?: Record<string, string | number>) => {
      let text = lookup(dictionaries[language], key)
      if (text === key) text = lookup(en, key)
      if (vars) for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{${k}}`, String(v))
      return text
    },
    [language],
  )
}
