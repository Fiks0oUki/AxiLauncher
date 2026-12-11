import { useEffect, useState } from 'react'
import { FolderOpen, Languages, MemoryStick, Palette, Zap } from 'lucide-react'
import { useI18n } from '../i18n'
import ThemePicker from '../components/ThemePicker'

interface SettingsViewProps {
  gameDir: string
  onGameDirChanged: () => Promise<void>
  onNotice: (message: string | null) => void
}

const MIN_MEMORY = 2
const MAX_MEMORY = 16

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

function SettingsView({
  gameDir,
  onGameDirChanged,
  onNotice
}: SettingsViewProps): React.JSX.Element {
  const { locale, setLocale, t } = useI18n()
  const [memory, setMemory] = useState(() => {
    const stored = Number(localStorage.getItem('axi-memory'))
    return stored >= MIN_MEMORY && stored <= MAX_MEMORY ? stored : 8
  })
  const [picking, setPicking] = useState(false)
  const [aikarFlags, setAikarFlags] = useState(
    () => localStorage.getItem('axi-aikar-flags') !== 'false'
  )

  useEffect(() => {
    localStorage.setItem('axi-memory', String(memory))
  }, [memory])

  useEffect(() => {
    localStorage.setItem('axi-aikar-flags', String(aikarFlags))
  }, [aikarFlags])

  const percent = ((memory - MIN_MEMORY) / (MAX_MEMORY - MIN_MEMORY)) * 100

  const pickFolder = async (): Promise<void> => {
    setPicking(true)
    try {
      const selected = await window.api.launcher.chooseGameDir()
      if (selected) {
        await onGameDirChanged()
        onNotice(t('settings.gameDir.updated'))
      }
    } catch (error) {
      onNotice(errorMessage(error))
    } finally {
      setPicking(false)
    }
  }

  return (
    <div>
      <div>
        <h1 className="text-[26px] font-semibold tracking-tight text-ink">{t('settings.title')}</h1>
        <p className="mt-1 text-[13px] text-muted">{t('settings.subtitle')}</p>
      </div>

      <div className="mt-6 max-w-2xl space-y-4">
        <section className="panel tint-mint rounded-2xl border border-line p-5">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <MemoryStick size={18} className="text-accent" />
              <div>
                <h2 className="text-[14px] font-semibold text-ink">{t('settings.memory.title')}</h2>
                <p className="mt-0.5 text-[12px] text-muted">{t('settings.memory.desc')}</p>
              </div>
            </div>
            <span className="shrink-0 text-[18px] font-semibold tabular-nums text-ink">
              {t('settings.memory.value', { value: memory })}
            </span>
          </div>

          <div className="mt-5">
            <input
              type="range"
              min={MIN_MEMORY}
              max={MAX_MEMORY}
              step={1}
              value={memory}
              onChange={(event) => setMemory(Number(event.target.value))}
              aria-label={t('settings.memory.aria')}
              className="mem-range"
              style={{ '--fill': `${percent}%` } as React.CSSProperties}
            />
            <div className="mt-2 flex justify-between text-[11px] tabular-nums text-muted">
              <span>{t('settings.memory.value', { value: MIN_MEMORY })}</span>
              <span>{t('settings.memory.value', { value: MAX_MEMORY })}</span>
            </div>
          </div>
        </section>

        <section className="panel tint-mix rounded-2xl border border-line p-5">
          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={aikarFlags}
              onChange={(event) => setAikarFlags(event.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent)]"
            />
            <span className="flex items-start gap-2.5">
              <Zap size={18} className="mt-0.5 shrink-0 text-accent" />
              <span>
                <span className="block text-[14px] font-semibold text-ink">
                  {t('settings.aikar.title')}
                </span>
                <span className="mt-0.5 block text-[12px] text-muted">
                  {t('settings.aikar.desc')}
                </span>
              </span>
            </span>
          </label>
        </section>

        <section className="panel tint-pink rounded-2xl border border-line p-5">
          <div className="flex items-center gap-2.5">
            <Languages size={18} className="text-accent" />
            <div>
              <h2 className="text-[14px] font-semibold text-ink">{t('settings.language.title')}</h2>
              <p className="mt-0.5 text-[12px] text-muted">{t('settings.language.desc')}</p>
            </div>
          </div>

          <div className="mt-4 grid max-w-xs grid-cols-2 gap-1 rounded-xl border border-line bg-canvas p-1">
            {(['ru', 'en'] as const).map((item) => {
              const active = locale === item
              return (
                <button
                  key={item}
                  type="button"
                  onClick={() => setLocale(item)}
                  aria-pressed={active}
                  className={`rounded-lg border px-3 py-2 text-[12.5px] font-medium transition-colors duration-150 ${
                    active
                      ? 'border-line bg-surface text-ink shadow-[var(--shadow-card)]'
                      : 'border-transparent text-muted hover:text-ink'
                  }`}
                >
                  {t(`settings.language.${item}`)}
                </button>
              )
            })}
          </div>
        </section>

        <section className="panel tint-green rounded-2xl border border-line p-5">
          <div className="flex items-center gap-2.5">
            <Palette size={18} className="text-accent" />
            <div>
              <h2 className="text-[14px] font-semibold text-ink">{t('settings.theme.title')}</h2>
              <p className="mt-0.5 text-[12px] text-muted">{t('settings.theme.desc')}</p>
            </div>
          </div>

          <div className="mt-4 max-w-xs">
            <ThemePicker />
          </div>
        </section>

        <section className="panel tint-cream rounded-2xl border border-line p-5">
          <div className="flex items-center gap-2.5">
            <FolderOpen size={18} className="text-accent" />
            <div>
              <h2 className="text-[14px] font-semibold text-ink">{t('settings.gameDir.title')}</h2>
              <p className="mt-0.5 text-[12px] text-muted">{t('settings.gameDir.desc')}</p>
            </div>
          </div>

          <div className="mt-4 flex items-center gap-3">
            <div className="min-w-0 flex-1 truncate rounded-xl border border-line bg-canvas px-3 py-2.5 text-[12.5px]">
              {gameDir ? (
                <span className="truncate text-ink" title={gameDir}>
                  {gameDir}
                </span>
              ) : (
                <span className="text-muted">{t('settings.gameDir.notSelected')}</span>
              )}
            </div>
            <button
              type="button"
              onClick={pickFolder}
              disabled={picking}
              className="shrink-0 rounded-xl border border-line bg-surface px-4 py-2.5 text-[12.5px] font-medium text-ink transition-colors duration-150 hover:bg-surface-2 disabled:opacity-50"
            >
              {picking ? t('settings.gameDir.choosing') : t('settings.gameDir.choose')}
            </button>
          </div>
        </section>
      </div>
    </div>
  )
}

export default SettingsView
