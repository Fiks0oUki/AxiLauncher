import { Minus, Square, X } from 'lucide-react'
import Logo from './Logo'
import { useI18n } from '../i18n'

const controlClass =
  'no-drag grid h-full w-11 place-items-center text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-ink'

interface TitlebarProps {
  onAxiClick: () => void
}

function Titlebar({ onAxiClick }: TitlebarProps): React.JSX.Element {
  const { t } = useI18n()
  const controls = window.api?.windowControls

  return (
    <header className="drag topbar flex h-9 shrink-0 items-center justify-between border-b border-line pl-4">
      <button
        type="button"
        onClick={onAxiClick}
        aria-label="AxiLauncher"
        className="no-drag flex select-none items-center gap-2 rounded-lg px-1 py-0.5 text-left transition-transform duration-150 active:scale-95"
      >
        <Logo className="h-4 w-4 text-accent" />
        <span className="text-[11px] font-medium text-muted">AxiLauncher</span>
      </button>
      <div className="no-drag flex h-full items-center">
        <button
          type="button"
          className={controlClass}
          onClick={() => controls?.minimize()}
          aria-label={t('titlebar.minimize')}
        >
          <Minus size={15} />
        </button>
        <button
          type="button"
          className={controlClass}
          onClick={() => controls?.toggleMaximize()}
          aria-label={t('titlebar.maximize')}
        >
          <Square size={12} />
        </button>
        <button
          type="button"
          className={controlClass}
          onClick={() => controls?.close()}
          aria-label={t('titlebar.close')}
        >
          <X size={16} />
        </button>
      </div>
    </header>
  )
}

export default Titlebar
