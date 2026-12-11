import { useEffect } from 'react'
import { UserRound } from 'lucide-react'
import { useI18n } from '../i18n'

interface AccountRequiredModalProps {
  onClose: () => void
  onOpenAccount: () => void
}

function AccountRequiredModal({
  onClose,
  onOpenAccount
}: AccountRequiredModalProps): React.JSX.Element {
  const { t } = useI18n()

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div
      className="animate-fade motion-reduce:animate-none fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="account-required-title"
        aria-describedby="account-required-desc"
        className="panel-pop animate-pop motion-reduce:animate-none w-full max-w-[400px] rounded-2xl border border-line p-6"
      >
        <span className="tint-pink grid h-12 w-12 place-items-center rounded-2xl border border-line bg-surface text-accent">
          <UserRound size={22} />
        </span>

        <h2
          id="account-required-title"
          className="mt-4 text-[16px] font-semibold tracking-tight text-ink"
        >
          {t('account.required.title')}
        </h2>
        <p id="account-required-desc" className="mt-1.5 text-[12.5px] leading-relaxed text-muted">
          {t('account.required.desc')}
        </p>

        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-line px-4 py-2 text-[13px] font-medium text-ink transition-colors duration-150 hover:bg-surface-2"
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            autoFocus
            onClick={onOpenAccount}
            className="btn-primary rounded-xl px-4 py-2 text-[13px] font-semibold text-primary-ink"
          >
            {t('account.required.open')}
          </button>
        </div>
      </div>
    </div>
  )
}

export default AccountRequiredModal
