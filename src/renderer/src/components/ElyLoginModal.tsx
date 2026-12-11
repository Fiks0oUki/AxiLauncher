import { useEffect, useRef, useState } from 'react'
import { Gamepad2, LogOut, ShieldCheck, UserRound, X } from 'lucide-react'
import type { ElyAccountInfo } from '../types'
import { useI18n } from '../i18n'

interface ElyLoginModalProps {
  onClose: () => void
  onSuccess: (account: ElyAccountInfo) => void
  onOffline: (nickname: string) => Promise<void>
  offlineNickname: string
  elyAccount: ElyAccountInfo | null
  onLogout: () => Promise<void>
}

type LoginTab = 'ely' | 'offline'

const fieldClass =
  'w-full rounded-xl border border-line bg-canvas px-3 py-2.5 text-[13px] text-ink placeholder:text-muted focus:border-accent focus:outline-none disabled:opacity-50'

const labelClass = 'mb-1.5 block text-[12px] font-medium text-ink'

const tabClass =
  'flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-[12.5px] font-semibold transition-colors duration-150'

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

function MicrosoftMark(): React.JSX.Element {
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden="true" fill="currentColor">
      <rect x="0" y="0" width="7" height="7" rx="0.5" />
      <rect x="9" y="0" width="7" height="7" rx="0.5" />
      <rect x="0" y="9" width="7" height="7" rx="0.5" />
      <rect x="9" y="9" width="7" height="7" rx="0.5" />
    </svg>
  )
}

function ElyLoginModal({
  onClose,
  onSuccess,
  onOffline,
  offlineNickname,
  elyAccount,
  onLogout
}: ElyLoginModalProps): React.JSX.Element {
  const { t } = useI18n()
  const [tab, setTab] = useState<LoginTab>('ely')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [showCode, setShowCode] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [offlineName, setOfflineName] = useState(offlineNickname)
  const [offlineSubmitting, setOfflineSubmitting] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const codeRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => {
    if (showCode) codeRef.current?.focus()
  }, [showCode])

  const canSubmit = Boolean(username.trim()) && Boolean(password) && !submitting
  const signedInName = elyAccount?.username ?? offlineNickname.trim()
  const signedIn = Boolean(signedInName)

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    if (!canSubmit) return

    setSubmitting(true)
    setError(null)
    try {
      const result = await window.api.ely.login({
        username: username.trim(),
        password,
        code: showCode ? code.trim() : undefined
      })

      if (!result.ok) {
        setError(result.message ?? t('ely.errorDefault'))
        if (result.requiresTwoFactor) {
          setShowCode(true)
        }
        return
      }

      if (result.account) onSuccess(result.account)
      else setError(t('ely.noProfile'))
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setSubmitting(false)
    }
  }

  const handleOffline = async (): Promise<void> => {
    const name = offlineName.trim()
    if (!name || offlineSubmitting) return

    setOfflineSubmitting(true)
    setError(null)
    try {
      await onOffline(name)
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setOfflineSubmitting(false)
    }
  }

  const handleLogout = async (): Promise<void> => {
    if (loggingOut) return

    setLoggingOut(true)
    setError(null)
    try {
      await onLogout()
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setLoggingOut(false)
    }
  }

  const selectTab = (next: LoginTab): void => {
    setTab(next)
    setError(null)
  }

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
        aria-labelledby="ely-login-title"
        className="panel-pop animate-pop motion-reduce:animate-none max-h-[90vh] w-full max-w-[420px] overflow-y-auto rounded-2xl border border-line p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="ely-login-title" className="text-[17px] font-semibold text-ink">
              {t('account.title')}
            </h2>
            <p className="mt-1 text-[12px] leading-relaxed text-muted">
              {tab === 'ely' ? t('ely.subtitle') : t('ely.offline.subtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-ink"
          >
            <X size={15} />
          </button>
        </div>

        {signedIn && (
          <div className="tint-mint mt-4 flex items-center gap-3 rounded-xl border border-line bg-canvas/60 p-3">
            <span className="relative grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-lg border border-line bg-surface text-accent">
              {elyAccount ? (
                <img
                  src={elyAccount.avatarUrl}
                  alt=""
                  draggable={false}
                  className="absolute -left-8 -top-8 h-auto w-[800%] max-w-none [image-rendering:pixelated]"
                />
              ) : (
                <UserRound size={17} />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-[13px] font-semibold text-ink">{signedInName}</span>
                <span className="shrink-0 rounded-full border border-line bg-surface px-1.5 py-0.5 text-[9px] font-semibold text-muted">
                  {elyAccount ? 'Ely.by' : t('account.offline')}
                </span>
              </div>
              <p className="mt-0.5 truncate text-[10.5px] text-muted">
                {elyAccount ? t('account.elyAccount') : t('account.offlineAccount')}
              </p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              aria-label={t('account.logout')}
              className="flex shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-[11.5px] font-medium text-ink transition-colors duration-150 hover:bg-surface disabled:cursor-not-allowed disabled:opacity-40"
            >
              <LogOut size={13} />
              {t('account.logout')}
            </button>
          </div>
        )}

        <div
          role="tablist"
          aria-label={t('ely.tabs.label')}
          className="mt-4 grid grid-cols-2 gap-1 rounded-xl border border-line bg-canvas p-1"
        >
          <button
            type="button"
            role="tab"
            id="ely-tab-ely"
            aria-selected={tab === 'ely'}
            aria-controls="ely-panel-ely"
            onClick={() => selectTab('ely')}
            className={`${tabClass} ${
              tab === 'ely' ? 'bg-accent text-primary-ink' : 'text-muted hover:text-ink'
            }`}
          >
            <ShieldCheck size={14} />
            {t('ely.tab.ely')}
          </button>
          <button
            type="button"
            role="tab"
            id="ely-tab-offline"
            aria-selected={tab === 'offline'}
            aria-controls="ely-panel-offline"
            onClick={() => selectTab('offline')}
            className={`${tabClass} ${
              tab === 'offline' ? 'bg-accent text-primary-ink' : 'text-muted hover:text-ink'
            }`}
          >
            <Gamepad2 size={14} />
            {t('ely.tab.offline')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected="false"
            aria-disabled="true"
            tabIndex={-1}
            className="col-span-2 flex cursor-not-allowed items-center justify-between gap-2 rounded-lg border border-dashed border-line bg-surface-2/60 px-3 py-2 text-[12px] font-medium text-muted opacity-70"
          >
            <span className="flex items-center gap-2">
              <MicrosoftMark />
              {t('account.microsoft')}
            </span>
            <span className="whitespace-nowrap rounded-full border border-line bg-canvas px-1.5 py-0.5 text-[9px] font-semibold text-muted">
              {t('account.inDevelopment')}
            </span>
          </button>
        </div>

        {tab === 'ely' ? (
          <div id="ely-panel-ely" role="tabpanel" aria-labelledby="ely-tab-ely">
            <div className="tint-mint mt-4 flex items-start gap-2.5 rounded-xl border border-line bg-canvas/60 p-3">
              <ShieldCheck size={15} className="mt-0.5 shrink-0 text-accent" />
              <div>
                <p className="text-[12px] font-medium text-ink">{t('ely.privacy.title')}</p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-muted">
                  {t('ely.privacy.desc')}
                </p>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
              <div>
                <label htmlFor="ely-username" className={labelClass}>
                  {t('ely.username')}
                </label>
                <input
                  id="ely-username"
                  autoFocus
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  placeholder="nickname@example.com"
                  autoComplete="username"
                  spellCheck={false}
                  className={fieldClass}
                />
              </div>

              <div>
                <label htmlFor="ely-password" className={labelClass}>
                  {t('ely.password')}
                </label>
                <input
                  id="ely-password"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="••••••••"
                  autoComplete="current-password"
                  className={fieldClass}
                />
              </div>

              {showCode ? (
                <div>
                  <label htmlFor="ely-code" className={labelClass}>
                    {t('ely.code')}
                  </label>
                  <input
                    id="ely-code"
                    ref={codeRef}
                    value={code}
                    onChange={(event) => setCode(event.target.value)}
                    placeholder="123456"
                    inputMode="numeric"
                    maxLength={10}
                    autoComplete="one-time-code"
                    className={fieldClass}
                  />
                  <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
                    {t('ely.codeHint')}
                  </p>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowCode(true)}
                  className="flex items-center gap-1.5 text-[11.5px] font-medium text-muted transition-colors duration-150 hover:text-ink"
                >
                  <ShieldCheck size={13} />
                  {t('ely.enable2fa')}
                </button>
              )}

              {error && <p className="text-[11.5px] leading-relaxed text-muted">{error}</p>}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-line px-4 py-2 text-[13px] font-medium text-ink transition-colors duration-150 hover:bg-surface-2"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={!canSubmit}
                  className="btn-primary rounded-xl px-4 py-2 text-[13px] font-semibold text-primary-ink disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {submitting ? t('ely.signingIn') : t('ely.signIn')}
                </button>
              </div>
            </form>
          </div>
        ) : (
          <div
            id="ely-panel-offline"
            role="tabpanel"
            aria-labelledby="ely-tab-offline"
            className="mt-4"
          >
            <div className="tint-mint flex items-start gap-2.5 rounded-xl border border-line bg-canvas/60 p-3">
              <Gamepad2 size={15} className="mt-0.5 shrink-0 text-accent" />
              <div>
                <p className="text-[12px] font-medium text-ink">{t('ely.offline.title')}</p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-muted">
                  {t('ely.offline.desc')}
                </p>
              </div>
            </div>

            <div className="mt-4">
              <label htmlFor="ely-offline-nickname" className={labelClass}>
                {t('ely.offline.nickname')}
              </label>
              <input
                id="ely-offline-nickname"
                autoFocus
                value={offlineName}
                onChange={(event) => setOfflineName(event.target.value)}
                placeholder={t('ely.offline.nickname')}
                maxLength={16}
                spellCheck={false}
                autoComplete="off"
                className={fieldClass}
              />
            </div>

            {error && <p className="mt-3 text-[11.5px] leading-relaxed text-muted">{error}</p>}

            <div className="mt-4">
              <button
                type="button"
                onClick={handleOffline}
                disabled={!offlineName.trim() || offlineSubmitting}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-3 py-2.5 text-[13px] font-semibold text-primary-ink transition-colors duration-150 hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Gamepad2 size={14} />
                {offlineSubmitting ? t('ely.offline.switching') : t('ely.offline.play')}
              </button>
              <p className="mt-2 text-[11px] leading-relaxed text-muted">
                {t('ely.offline.warning')}
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default ElyLoginModal
