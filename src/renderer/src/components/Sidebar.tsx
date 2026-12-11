import {
  ChevronRight,
  Compass,
  LayoutGrid,
  MessageCircle,
  Settings,
  Star,
  UserRound
} from 'lucide-react'
import Logo from './Logo'
import type { ElyAccountInfo, Tab } from '../types'
import { useI18n } from '../i18n'

interface SidebarProps {
  tab: Tab
  onTabChange: (tab: Tab) => void
  elyAccount: ElyAccountInfo | null
  nickname: string
  onAccountClick: () => void
  onOpenChat: () => void
  onAxiClick: () => void
}

const navItems = [
  { id: 'builds', label: 'nav.builds', Icon: LayoutGrid },
  { id: 'modrinth', label: 'nav.modrinth', Icon: Compass },
  { id: 'author', label: 'nav.author', Icon: Star },
  { id: 'settings', label: 'nav.settings', Icon: Settings }
] as const

const navBase =
  'flex items-center gap-2.5 rounded-xl border px-3 py-2 text-[13px] font-medium transition-colors duration-150'

function Sidebar({
  tab,
  onTabChange,
  elyAccount,
  nickname,
  onAccountClick,
  onOpenChat,
  onAxiClick
}: SidebarProps): React.JSX.Element {
  const { t } = useI18n()
  const offlineName = nickname.trim()
  const accountName = elyAccount?.username ?? offlineName

  return (
    <aside className="sidebar flex w-60 shrink-0 flex-col border-r border-line p-4">
      <button
        type="button"
        onClick={onAxiClick}
        aria-label="AxiLauncher"
        className="mb-5 flex select-none items-center gap-2.5 rounded-xl px-1 text-left transition-transform duration-150 active:scale-95"
      >
        <Logo className="h-8 w-8 text-accent" />
        <span className="text-[15px] font-semibold tracking-tight text-ink">AxiLauncher</span>
      </button>

      <nav className="mt-6 flex flex-col gap-1">
        {navItems.map(({ id, label, Icon }) => {
          const active = tab === id
          return (
            <button
              key={id}
              type="button"
              onClick={() => onTabChange(id)}
              aria-current={active ? 'page' : undefined}
              className={`${navBase} ${
                active
                  ? 'border-line bg-surface tint-mint text-ink shadow-[var(--shadow-card)]'
                  : 'border-transparent text-muted hover:bg-surface-2 hover:text-ink'
              }`}
            >
              <Icon size={17} className={active ? 'text-accent' : 'text-muted'} />
              <span className="truncate">{t(label)}</span>
            </button>
          )
        })}
      </nav>

      <button
        type="button"
        onClick={onOpenChat}
        className={`${navBase} mt-1 border-transparent text-muted hover:bg-surface-2 hover:text-ink`}
      >
        <MessageCircle size={17} className="text-accent" />
        <span className="truncate">{t('nav.axiChat')}</span>
      </button>

      <div className="panel tint-pink mt-auto rounded-2xl border border-line p-3">
        <button
          type="button"
          onClick={onAccountClick}
          className="flex w-full items-center gap-2.5 rounded-xl px-1.5 py-1.5 text-left transition-colors duration-150 hover:bg-surface-2"
        >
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
              <span className="truncate text-[13px] font-semibold text-ink">
                {accountName || t('account.title')}
              </span>
              {elyAccount ? (
                <span className="badge-mint shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold">
                  Ely.by
                </span>
              ) : (
                accountName && (
                  <span className="shrink-0 rounded-full border border-line bg-surface-2 px-1.5 py-0.5 text-[9px] font-semibold text-muted">
                    {t('account.offline')}
                  </span>
                )
              )}
            </div>
            <p className="truncate text-[10.5px] text-muted">
              {elyAccount
                ? t('account.elyAccount')
                : accountName
                  ? t('account.offlineAccount')
                  : t('account.signInHint')}
            </p>
          </div>
          <ChevronRight size={15} className="shrink-0 text-muted" />
        </button>
      </div>
    </aside>
  )
}

export default Sidebar
