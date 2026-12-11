import { useEffect, useRef, useState } from 'react'
import {
  Check,
  Download,
  FolderOpen,
  Play,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Square,
  Terminal,
  Trash2,
  X
} from 'lucide-react'
import BuildModal from '../components/BuildModal'
import ContentManager from '../components/ContentManager'
import Logo from '../components/Logo'
import type {
  Build,
  CreateBuildInput,
  GameLogEntry,
  GameSessionState,
  LaunchProgress,
  RepairState
} from '../types'
import { useI18n } from '../i18n'

const cardTints = ['tint-mint', 'tint-pink', 'tint-green', 'tint-cream'] as const

interface BuildsViewProps {
  builds: Build[]
  selectedId: string | null
  loaded: boolean
  session: GameSessionState
  progress: LaunchProgress | null
  logs: GameLogEntry[]
  consoleOpen: boolean
  repair: RepairState
  onConsoleOpenChange: (open: boolean) => void
  onSelect: (id: string) => void
  onCreate: (input: CreateBuildInput) => Promise<Build>
  onImport: () => void
  onDelete: (id: string) => Promise<void>
  onOpenFolder: (id: string) => Promise<void>
  onLaunch: (build: Build) => Promise<void>
  onStop: () => Promise<void>
  onRepair: (build: Build) => Promise<void>
  onNotice: (message: string | null) => void
}

function BuildsView({
  builds,
  selectedId,
  loaded,
  session,
  progress,
  logs,
  consoleOpen,
  repair,
  onConsoleOpenChange,
  onSelect,
  onCreate,
  onImport,
  onDelete,
  onOpenFolder,
  onLaunch,
  onStop,
  onRepair,
  onNotice
}: BuildsViewProps): React.JSX.Element {
  const { t } = useI18n()
  const [modalOpen, setModalOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<Build | null>(null)
  const [repairTarget, setRepairTarget] = useState<Build | null>(null)
  const [manageTarget, setManageTarget] = useState<Build | null>(null)
  const [deleting, setDeleting] = useState(false)
  const logRef = useRef<HTMLDivElement | null>(null)

  const selected = builds.find((build) => build.id === selectedId) ?? null
  const activeBuild = session.buildId
    ? (builds.find((build) => build.id === session.buildId) ?? null)
    : null
  const activeProgress = progress && progress.buildId === session.buildId ? progress : null
  const selectedProgress = selected && progress?.buildId === selected.id ? progress : null
  const runningForSelected = session.running && session.buildId === selected?.id
  const repairForSelected = repair.active && repair.buildId === selected?.id ? repair : null
  const consoleBuildId = session.buildId ?? repair.buildId
  const consoleLogs = consoleBuildId
    ? logs.filter((entry) => entry.buildId === consoleBuildId)
    : logs

  useEffect(() => {
    const element = logRef.current
    if (element) element.scrollTop = element.scrollHeight
  }, [logs, consoleOpen, session.buildId])

  const handleLaunch = (): void => {
    if (!selected || session.running) return
    void onLaunch(selected)
  }

  const confirmDelete = async (): Promise<void> => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await onDelete(deleteTarget.id)
      setDeleteTarget(null)
    } finally {
      setDeleting(false)
    }
  }

  const confirmRepair = async (): Promise<void> => {
    if (!repairTarget || repair.active) return
    const target = repairTarget
    setRepairTarget(null)
    onSelect(target.id)
    await onRepair(target)
  }

  let statusLabel = t('builds.status.ready')
  if (repairForSelected) {
    statusLabel = t('builds.status.repairing')
  } else if (session.running) {
    statusLabel = runningForSelected
      ? t(`launch.stage.${selectedProgress?.stage ?? 'launch'}`)
      : t('builds.status.runningOther', { name: activeBuild?.name ?? '—' })
  } else if (session.buildId === selected?.id && session.exitCode !== null) {
    statusLabel =
      session.exitCode === 0
        ? t('builds.status.finished')
        : t('builds.status.finishedCode', { code: session.exitCode })
  }

  const progressPercent = repairForSelected
    ? repairForSelected.percent
    : (selectedProgress?.percent ?? 0)
  const statusDetail =
    repairForSelected?.detail ?? (runningForSelected ? (selectedProgress?.detail ?? null) : null)
  const showProgress =
    Boolean(repairForSelected) ||
    Boolean(runningForSelected && selectedProgress && selectedProgress.stage !== 'running')

  const consoleStatus = repairForSelected
    ? (repairForSelected.detail ?? t('builds.console.repairing'))
    : session.running
      ? (activeProgress?.detail ?? t(`launch.stage.${activeProgress?.stage ?? 'running'}`))
      : session.exitCode !== null
        ? t('builds.status.finishedCode', { code: session.exitCode })
        : t('builds.console.waiting')

  return (
    <div>
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight text-ink">{t('builds.title')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('builds.subtitle')}</p>
        </div>
        {builds.length > 0 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onImport}
              className="btn-ghost-accent inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[13px] font-medium"
            >
              <Download size={16} />
              {t('builds.import')}
            </button>
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="tint-mint inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 py-2 text-[13px] font-medium text-ink shadow-[var(--shadow-card)] transition-colors duration-150 hover:bg-surface-2"
            >
              <Plus size={16} className="text-accent" />
              {t('builds.create')}
            </button>
          </div>
        )}
      </div>

      {!loaded && <p className="mt-10 text-[13px] text-muted">{t('builds.loading')}</p>}

      {loaded && builds.length === 0 && (
        <div className="tint-mix mt-8 flex min-h-[58vh] flex-col items-center justify-center rounded-3xl border border-dashed border-line px-6 py-16 text-center panel">
          <div className="relative grid place-items-center">
            <span className="absolute h-24 w-24 rounded-full bg-accent/20 blur-2xl" />
            <Logo className="relative h-20 w-20 text-accent" />
          </div>
          <h2 className="mt-6 text-[20px] font-semibold text-ink">{t('builds.empty.title')}</h2>
          <p className="mt-2 max-w-sm text-[13px] leading-relaxed text-muted">
            {t('builds.empty.desc')}
          </p>
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="btn-primary mt-6 inline-flex h-12 items-center gap-2 rounded-xl px-6 text-[14px] font-semibold text-primary-ink"
          >
            <Plus size={18} />
            {t('builds.empty.create')}
          </button>
          <button
            type="button"
            onClick={onImport}
            className="btn-ghost-accent mt-3 inline-flex h-11 items-center gap-2 rounded-xl px-5 text-[13px] font-medium"
          >
            <Download size={16} />
            {t('builds.import')}
          </button>
        </div>
      )}

      {loaded && builds.length > 0 && (
        <>
          <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {builds.map((build, index) => {
              const active = build.id === selectedId
              const deleteDisabled =
                (session.running && session.buildId === build.id) ||
                (repair.active && repair.buildId === build.id)
              return (
                <div
                  key={build.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelect(build.id)}
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget) return
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      onSelect(build.id)
                    }
                  }}
                  aria-pressed={active}
                  className={`panel panel-hover ${cardTints[index % cardTints.length]} flex cursor-pointer flex-col rounded-2xl border p-5 text-left transition-colors duration-200 ${
                    active
                      ? 'border-accent'
                      : 'border-line hover:-translate-y-0.5 hover:border-line-strong'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="badge-mint rounded-full px-2 py-0.5 text-[11px] font-medium">
                      {build.loader}
                    </span>
                    {active ? (
                      <span className="grid h-5 w-5 place-items-center rounded-full bg-accent text-primary-ink">
                        <Check size={12} strokeWidth={3} />
                      </span>
                    ) : (
                      <span className="h-5 w-5" />
                    )}
                  </div>
                  <h3 className="mt-7 truncate text-[17px] font-semibold text-ink">{build.name}</h3>
                  <div className="mt-1.5">
                    <span className="badge-mint inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium">
                      Minecraft {build.version}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-[11px] text-muted">
                    {build.loaderVersion
                      ? `${build.loader} ${build.loaderVersion}`
                      : t('builds.noMods')}
                  </p>

                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation()
                      onSelect(build.id)
                      setManageTarget(build)
                    }}
                    className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2 text-[12px] font-medium text-ink transition-colors duration-150 hover:border-line-strong hover:bg-surface-2"
                  >
                    <SlidersHorizontal size={14} className="text-accent" />
                    {t('builds.manage')}
                  </button>

                  <div className="mt-4 flex items-center gap-1 border-t border-line pt-3">
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation()
                        onOpenFolder(build.id)
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11.5px] text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-ink"
                    >
                      <FolderOpen size={13} />
                      {t('builds.openFolder')}
                    </button>
                    <button
                      type="button"
                      title={t('builds.reinstall')}
                      aria-label={t('builds.reinstallAria', { name: build.name })}
                      disabled={repair.active || session.running}
                      onClick={(event) => {
                        event.stopPropagation()
                        onSelect(build.id)
                        setRepairTarget(build)
                      }}
                      className="btn-ghost-accent grid h-7 w-7 place-items-center rounded-lg disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <RefreshCw size={13} />
                    </button>
                    <button
                      type="button"
                      disabled={deleteDisabled}
                      onClick={(event) => {
                        event.stopPropagation()
                        setDeleteTarget(build)
                      }}
                      className="ml-auto inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11.5px] text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Trash2 size={13} />
                      {t('builds.delete')}
                    </button>
                  </div>
                </div>
              )
            })}
          </div>

          <div className="panel tint-mix mt-6 rounded-2xl border border-line p-4">
            <div className="flex items-center gap-4">
              <div className="min-w-0 flex-1">
                <p className="text-[12px] text-muted">{statusLabel}</p>
                <p className="mt-0.5 truncate text-[15px] font-medium text-ink">
                  {selected ? `${selected.name} · ${selected.version}` : t('builds.notSelected')}
                </p>
                {statusDetail && (
                  <p className="mt-0.5 truncate text-[11.5px] text-muted">{statusDetail}</p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {(session.buildId || repair.buildId || logs.length > 0) && (
                  <button
                    type="button"
                    onClick={() => onConsoleOpenChange(!consoleOpen)}
                    aria-pressed={consoleOpen}
                    className="inline-flex h-11 items-center gap-2 rounded-xl border border-line bg-surface px-3.5 text-[13px] font-medium text-ink transition-colors duration-150 hover:bg-surface-2"
                  >
                    <Terminal size={15} className="text-accent" />
                    {t('builds.console')}
                  </button>
                )}
                {session.running ? (
                  <button
                    type="button"
                    onClick={() => void onStop()}
                    className="inline-flex h-11 items-center gap-2 rounded-xl border border-line bg-surface px-5 text-[14px] font-semibold text-ink transition-colors duration-150 hover:bg-surface-2"
                  >
                    <Square size={13} fill="currentColor" strokeWidth={0} />
                    {t('builds.stop')}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleLaunch}
                    disabled={!selected || repair.active}
                    className="btn-primary inline-flex h-11 shrink-0 items-center gap-2 rounded-xl px-6 text-[14px] font-semibold text-primary-ink disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Play size={16} fill="currentColor" strokeWidth={0} />
                    {t('builds.play')}
                  </button>
                )}
              </div>
            </div>
            {showProgress && (
              <div className="mt-3">
                <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
                  <div
                    className="progress-fill h-full origin-left rounded-full transition-transform duration-300"
                    style={{ transform: `scaleX(${progressPercent / 100})` }}
                  />
                </div>
                <p className="mt-1.5 text-right text-[11px] tabular-nums text-muted">
                  {progressPercent}%
                </p>
              </div>
            )}
          </div>

          {consoleOpen && consoleBuildId && (
            <section className="panel mt-4 overflow-hidden rounded-2xl border border-line">
              <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
                <div className="min-w-0">
                  <h2 className="text-[13px] font-semibold text-ink">
                    {t('builds.console.title')}
                  </h2>
                  <p className="mt-0.5 truncate text-[11.5px] text-muted">{consoleStatus}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {session.running && (
                    <button
                      type="button"
                      onClick={() => void onStop()}
                      className="rounded-lg border border-line px-2.5 py-1.5 text-[11.5px] font-medium text-ink transition-colors duration-150 hover:bg-surface-2"
                    >
                      {t('builds.stop')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onConsoleOpenChange(false)}
                    aria-label={t('builds.console.hide')}
                    className="grid h-7 w-7 place-items-center rounded-lg text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-ink"
                  >
                    <X size={15} />
                  </button>
                </div>
              </div>
              <div
                ref={logRef}
                className="scroll-slim tint-mint h-64 overflow-y-auto whitespace-pre-wrap break-words bg-canvas px-4 py-3 font-mono text-[11.5px] leading-relaxed"
              >
                {consoleLogs.length === 0 ? (
                  <p className="text-muted">{t('builds.console.waiting')}</p>
                ) : (
                  consoleLogs.map((entry, index) => (
                    <div
                      key={`${entry.at}-${index}`}
                      className={
                        entry.stream === 'stderr'
                          ? 'text-accent'
                          : entry.stream === 'system'
                            ? 'text-muted'
                            : 'text-ink/80'
                      }
                    >
                      {entry.line}
                    </div>
                  ))
                )}
              </div>
            </section>
          )}
        </>
      )}

      {modalOpen && <BuildModal onClose={() => setModalOpen(false)} onCreate={onCreate} />}

      {manageTarget && (
        <ContentManager
          build={manageTarget}
          onClose={() => setManageTarget(null)}
          onNotice={onNotice}
        />
      )}

      {deleteTarget && (
        <div
          className="animate-fade fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
          onClick={(event) => {
            if (event.target === event.currentTarget && !deleting) setDeleteTarget(null)
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="panel-pop animate-pop w-full max-w-[400px] rounded-2xl border border-line p-6"
          >
            <h2 className="text-[17px] font-semibold text-ink">{t('builds.delete.title')}</h2>
            <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
              {t('builds.delete.desc', { name: deleteTarget.name })}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                className="rounded-xl border border-line px-4 py-2 text-[13px] font-medium text-ink transition-colors duration-150 hover:bg-surface-2 disabled:opacity-50"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                disabled={deleting}
                className="btn-primary rounded-xl px-4 py-2 text-[13px] font-semibold text-primary-ink disabled:opacity-50"
              >
                {deleting ? t('common.deleting') : t('builds.delete')}
              </button>
            </div>
          </div>
        </div>
      )}

      {repairTarget && (
        <div
          className="animate-fade fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
          onClick={(event) => {
            if (event.target === event.currentTarget) setRepairTarget(null)
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="repair-title"
            className="panel-pop animate-pop w-full max-w-[440px] rounded-2xl border border-line p-6"
          >
            <div className="flex items-start gap-3">
              <span className="tint-mix grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-ink">
                <RefreshCw size={18} />
              </span>
              <div className="min-w-0">
                <h2 id="repair-title" className="text-[17px] font-semibold text-ink">
                  {t('builds.repair.title')}
                </h2>
                <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
                  {t('builds.repair.desc')}
                </p>
                <p className="mt-2 truncate text-[11.5px] text-muted">
                  {t('builds.repair.target', {
                    name: repairTarget.name,
                    version: repairTarget.version
                  })}
                </p>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRepairTarget(null)}
                className="rounded-xl border border-line px-4 py-2 text-[13px] font-medium text-ink transition-colors duration-150 hover:bg-surface-2"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={() => void confirmRepair()}
                disabled={repair.active}
                className="btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-[13px] font-semibold text-primary-ink disabled:opacity-50"
              >
                <RefreshCw size={14} />
                {t('builds.repair.confirm')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default BuildsView
