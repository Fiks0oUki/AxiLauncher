import { useSyncExternalStore } from 'react'
import type { Theme } from '../types'

const STORAGE_KEY = 'axi-theme'
const ANIMATION_MS = 220

const THEME_CLASSES: Partial<Record<Theme, string>> = {
  dark: 'dark',
  winter: 'theme-winter',
  newyear: 'theme-newyear',
  secret: 'secret'
}

function readStoredTheme(): Theme {
  const stored = localStorage.getItem(STORAGE_KEY)
  return stored === 'dark' || stored === 'winter' || stored === 'newyear' || stored === 'secret'
    ? stored
    : 'light'
}

let current: Theme = readStoredTheme()
const listeners = new Set<() => void>()
let animationTimer = 0

function applyTheme(theme: Theme): void {
  const root = document.documentElement
  for (const className of Object.values(THEME_CLASSES)) {
    if (className) root.classList.remove(className)
  }
  const active = THEME_CLASSES[theme]
  if (active) root.classList.add(active)
}

// Применяем сохранённую тему до первого рендера, без анимации.
applyTheme(current)

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function setTheme(next: Theme): void {
  if (next === current) return

  current = next
  localStorage.setItem(STORAGE_KEY, next)
  applyTheme(next)

  const reduceMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches

  if (!reduceMotion) {
    const root = document.documentElement
    window.clearTimeout(animationTimer)
    root.classList.add('theme-anim')
    animationTimer = window.setTimeout(() => root.classList.remove('theme-anim'), ANIMATION_MS)
  }

  for (const listener of listeners) listener()
}

export function useTheme(): Theme {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => current
  )
}
