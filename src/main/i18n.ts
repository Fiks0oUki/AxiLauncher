import { translate } from '../shared/i18n'
import type { TranslationKey, TranslationParams } from '../shared/i18n'
import { getLocale } from './store'

export function tr(key: TranslationKey, params?: TranslationParams): string {
  return translate(getLocale() ?? 'ru', key, params)
}
