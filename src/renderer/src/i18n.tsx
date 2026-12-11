import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { detectLocale, isLocale, translate } from '../../shared/i18n'
import type { TranslationKey, TranslationParams } from '../../shared/i18n'
import type { Locale } from '../../shared/types'

interface I18nContextValue {
  locale: Locale
  setLocale: (locale: Locale) => void
  t: (key: TranslationKey, params?: TranslationParams) => string
}

const I18nContext = createContext<I18nContextValue | null>(null)

export function I18nProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [locale, setLocaleState] = useState<Locale>(() => detectLocale(navigator.language))

  useEffect(() => {
    const api = window.api
    if (!api) return
    let cancelled = false

    api.launcher
      .getState()
      .then((state) => {
        if (cancelled) return
        if (isLocale(state.locale)) {
          setLocaleState(state.locale)
        } else {
          void api.launcher.setLocale(detectLocale(navigator.language))
        }
      })
      .catch(() => undefined)

    return () => {
      cancelled = true
    }
  }, [])

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next)
    const api = window.api
    if (api) void api.launcher.setLocale(next).catch(() => undefined)
  }, [])

  const t = useCallback(
    (key: TranslationKey, params?: TranslationParams) => translate(locale, key, params),
    [locale]
  )

  const value = useMemo(() => ({ locale, setLocale, t }), [locale, setLocale, t])

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useI18n(): I18nContextValue {
  const context = useContext(I18nContext)
  if (!context) throw new Error('useI18n must be used within I18nProvider')
  return context
}
