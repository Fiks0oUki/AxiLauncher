import { FolderOpen, Terminal, X } from 'lucide-react'
import Logo from './Logo'
import { useI18n } from '../i18n'
import type { CrashDiagnosis } from '../lib/diagnosis'
import type { TranslationKey } from '../../../shared/i18n'

interface AxiChatProps {
  diagnosis: CrashDiagnosis | null
  buildId: string | null
  buildName: string | null
  onClose: () => void
  onOpenConsole: () => void
  onOpenFolder: () => void
}

function AxiChat({
  diagnosis,
  buildId,
  buildName,
  onClose,
  onOpenConsole,
  onOpenFolder
}: AxiChatProps): React.JSX.Element {
  const { t } = useI18n()

  const unknown = diagnosis?.category === 'unknown'
  const title = !diagnosis
    ? ''
    : unknown
      ? t('axi.chat.unknown.title')
      : t(`axi.chat.category.${diagnosis.category}.title` as TranslationKey)
  const description = !diagnosis
    ? ''
    : unknown
      ? t('axi.chat.unknown.desc')
      : t(`axi.chat.category.${diagnosis.category}.desc` as TranslationKey)
  const tip = !diagnosis
    ? t('axi.chat.idle.tip')
    : unknown
      ? t('axi.chat.unknown.tip')
      : t(`axi.chat.category.${diagnosis.category}.tip` as TranslationKey)
  const greeting = !diagnosis
    ? t('axi.chat.greeting.idle')
    : diagnosis.severity === 'crash'
      ? t('axi.chat.greeting.crash')
      : t('axi.chat.greeting.error')

  return (
    <div className="fixed bottom-5 right-5 z-50 w-[min(390px,calc(100vw-2.5rem))]">
      <div className="panel-pop animate-pop flex max-h-[min(620px,calc(100vh-2.5rem))] flex-col overflow-hidden rounded-2xl border border-line">
        <div className="flex items-center gap-3 border-b border-line px-4 py-3">
          <span className="tint-mix grid h-10 w-10 shrink-0 place-items-center rounded-full border border-line bg-surface-2">
            <Logo className="h-7 w-7" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[13.5px] font-semibold text-ink">{t('axi.chat.title')}</p>
            <p className="truncate text-[11px] text-muted">{t('axi.chat.subtitle')}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('axi.chat.close')}
            className="grid h-7 w-7 place-items-center rounded-lg text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-ink"
          >
            <X size={15} />
          </button>
        </div>

        <div className="scroll-slim flex-1 space-y-3 overflow-y-auto bg-canvas/60 px-4 py-4">
          <div className="flex items-start gap-2">
            <span className="tint-mix mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full border border-line bg-surface-2">
              <Logo className="h-5 w-5" />
            </span>
            <div className="rounded-2xl rounded-tl-md border border-line bg-surface px-3 py-2 text-[12.5px] leading-relaxed text-ink">
              {greeting}
            </div>
          </div>

          {diagnosis && (
            <div className="ml-9 rounded-2xl border border-line bg-surface px-3.5 py-3">
              <p
                className={`text-[12.5px] font-semibold ${unknown ? 'text-accent-ink' : 'text-ink'}`}
              >
                {title}
              </p>
              <p className="mt-1.5 text-[12px] leading-relaxed text-muted">{description}</p>
              {buildName && (
                <p className="mt-2 truncate text-[11px] text-muted">
                  {t('axi.chat.build', { name: buildName })}
                </p>
              )}
              {diagnosis.exitCode !== null && (
                <p className="mt-1 text-[11px] tabular-nums text-muted">
                  {t('axi.chat.exitCode', { code: diagnosis.exitCode })}
                </p>
              )}
            </div>
          )}

          <div className="flex items-start gap-2">
            <span className="tint-mix mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full border border-line bg-surface-2">
              <Logo className="h-5 w-5" />
            </span>
            <div className="rounded-2xl rounded-tl-md border border-line bg-surface px-3 py-2 text-[12.5px] leading-relaxed text-ink">
              <span className="font-medium">{t('axi.chat.tipLabel')} </span>
              {tip}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 border-t border-line px-4 py-2.5">
          <button
            type="button"
            onClick={onOpenConsole}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-[11.5px] font-medium text-ink transition-colors duration-150 hover:bg-surface-2"
          >
            <Terminal size={13} className="text-accent" />
            {t('axi.chat.action.console')}
          </button>
          <button
            type="button"
            onClick={onOpenFolder}
            disabled={!buildId}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-[11.5px] font-medium text-ink transition-colors duration-150 hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <FolderOpen size={13} className="text-accent" />
            {t('axi.chat.action.folder')}
          </button>
        </div>
      </div>
    </div>
  )
}

export default AxiChat
