import { Moon, PartyPopper, Snowflake, Sun } from 'lucide-react'
import type { TranslationKey } from '../../../shared/i18n'
import { useI18n } from '../i18n'
import { setTheme, useTheme } from '../lib/theme'
import type { Theme } from '../types'

const options: { id: Theme; label: TranslationKey; Icon: typeof Sun }[] = [
  { id: 'light', label: 'theme.light', Icon: Sun },
  { id: 'dark', label: 'theme.dark', Icon: Moon },
  { id: 'winter', label: 'theme.winter', Icon: Snowflake },
  { id: 'newyear', label: 'theme.newyear', Icon: PartyPopper }
]

function ThemePicker(): React.JSX.Element {
  const { t } = useI18n()
  const theme = useTheme()

  return (
    <div className="grid grid-cols-2 gap-2">
      {options.map(({ id, label, Icon }) => {
        const active = theme === id
        return (
          <button
            key={id}
            type="button"
            onClick={() => setTheme(id)}
            aria-pressed={active}
            className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-[12.5px] font-medium transition-colors duration-150 ${
              active
                ? 'border-accent bg-accent-soft text-ink shadow-[var(--shadow-card)]'
                : 'border-line bg-surface-2 text-muted hover:text-ink'
            }`}
          >
            <Icon size={16} className={active ? 'text-accent' : 'text-muted'} />
            <span className="truncate">{t(label)}</span>
          </button>
        )
      })}
    </div>
  )
}

export default ThemePicker
