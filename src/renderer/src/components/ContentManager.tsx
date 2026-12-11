import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CircleArrowUp,
  CircleCheck,
  Package,
  Palette,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  X
} from 'lucide-react'
import ContentSearch from './ContentSearch'
import type {
  Build,
  ContentFile,
  ContentUpdateResult,
  InstallableKind,
  ProjectInfo
} from '../types'
import { useI18n } from '../i18n'

interface ContentManagerProps {
  build: Build
  onClose: () => void
  onNotice: (message: string | null) => void
}

type ManageTab = InstallableKind | 'add'

const tabs = [
  { id: 'mod', label: 'content.tabs.mods', Icon: Package },
  { id: 'shader', label: 'content.tabs.shaders', Icon: Sparkles },
  { id: 'resourcepack', label: 'content.tabs.resourcepacks', Icon: Palette },
  { id: 'add', label: 'content.tabs.add', Icon: Plus }
] as const

const folderNames: Record<InstallableKind, string> = {
  mod: 'mods',
  shader: 'shaderpacks',
  resourcepack: 'resourcepacks'
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

function fileKey(file: ContentFile): string {
  return `${file.kind}:${file.baseName}`
}

function emptyUpdate(error: string | null): ContentUpdateResult {
  return {
    hasUpdate: false,
    currentVersion: null,
    latestVersion: null,
    url: null,
    filename: null,
    projectId: null,
    versionId: null,
    error
  }
}

function ContentManager({ build, onClose, onNotice }: ContentManagerProps): React.JSX.Element {
  const { t } = useI18n()
  const [tab, setTab] = useState<ManageTab>('mod')
  const [files, setFiles] = useState<ContentFile[] | null>(null)
  const [projects, setProjects] = useState<Record<string, ProjectInfo>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<Record<string, boolean>>({})
  const [updates, setUpdates] = useState<Record<string, ContentUpdateResult>>({})
  const [checkingKeys, setCheckingKeys] = useState<Record<string, boolean>>({})
  const [checking, setChecking] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<ContentFile | null>(null)
  const [deleting, setDeleting] = useState(false)

  const refresh = useCallback(async (): Promise<void> => {
    setLoading(true)
    setError(null)
    try {
      const list = await window.api.content.list(build.id)
      setFiles(list)

      const ids = Array.from(
        new Set(list.map((file) => file.projectId).filter((id): id is string => Boolean(id)))
      )
      if (ids.length) {
        try {
          const infos = await window.api.catalog.getProjects(ids)
          setProjects((current) => {
            const next = { ...current }
            for (const info of infos) next[info.projectId] = info
            return next
          })
        } catch {
          // Иконки необязательны: файлы всё равно показываются.
        }
      }
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [build.id])

  useEffect(() => {
    void refresh()
  }, [refresh])

  useEffect(() => {
    return window.api.content.onChanged(() => {
      void refresh()
    })
  }, [refresh])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        if (deleteTarget) setDeleteTarget(null)
        else onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, deleteTarget])

  const formatSize = (bytes: number): string => {
    if (bytes < 1024) return t('size.bytes', { size: bytes })
    if (bytes < 1024 * 1024) return t('size.kb', { size: (bytes / 1024).toFixed(0) })
    return t('size.mb', { size: (bytes / (1024 * 1024)).toFixed(1) })
  }

  const currentFiles = useMemo(() => {
    if (!files || tab === 'add') return []
    return files.filter((file) => file.kind === tab)
  }, [files, tab])

  const enabledCount = currentFiles.filter((file) => file.enabled).length
  const updateCount = currentFiles.filter((file) => updates[fileKey(file)]?.hasUpdate).length
  const instanceFolder = build.dir.split(/[\\/]/).filter(Boolean).pop() ?? build.name

  const handleToggle = async (file: ContentFile): Promise<void> => {
    const key = fileKey(file)
    setBusy((current) => ({ ...current, [key]: true }))
    try {
      await window.api.content.toggle({
        buildId: build.id,
        kind: file.kind,
        filename: file.filename,
        enabled: !file.enabled
      })
      await refresh()
    } catch (err) {
      onNotice(errorMessage(err))
    } finally {
      setBusy((current) => {
        const next = { ...current }
        delete next[key]
        return next
      })
    }
  }

  const confirmDelete = async (): Promise<void> => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await window.api.content.remove({
        buildId: build.id,
        kind: deleteTarget.kind,
        filename: deleteTarget.filename
      })
      setDeleteTarget(null)
      await refresh()
    } catch (err) {
      onNotice(errorMessage(err))
    } finally {
      setDeleting(false)
    }
  }

  const checkOne = async (file: ContentFile): Promise<void> => {
    const key = fileKey(file)
    setCheckingKeys((current) => ({ ...current, [key]: true }))
    try {
      const result = await window.api.content.checkUpdate({
        buildId: build.id,
        kind: file.kind,
        filename: file.filename
      })
      setUpdates((current) => ({ ...current, [key]: result }))
    } catch (err) {
      setUpdates((current) => ({ ...current, [key]: emptyUpdate(errorMessage(err)) }))
    } finally {
      setCheckingKeys((current) => {
        const next = { ...current }
        delete next[key]
        return next
      })
    }
  }

  const checkUpdates = async (): Promise<void> => {
    if (tab === 'add' || currentFiles.length === 0) return

    setChecking(true)
    for (const file of currentFiles) {
      await checkOne(file)
    }
    setChecking(false)
  }

  const applyUpdate = async (file: ContentFile, update: ContentUpdateResult): Promise<void> => {
    if (!update.url || !update.filename) return
    const key = fileKey(file)
    setBusy((current) => ({ ...current, [key]: true }))
    try {
      const result = await window.api.content.applyUpdate({
        buildId: build.id,
        kind: file.kind,
        filename: file.filename,
        newFilename: update.filename,
        url: update.url,
        projectId: update.projectId
      })
      if (!result.ok) throw new Error(result.message || t('content.updateFailed'))
      setUpdates((current) => {
        const next = { ...current }
        delete next[key]
        return next
      })
      await refresh()
      onNotice(t('content.updated', { version: update.latestVersion ?? '—' }))
    } catch (err) {
      onNotice(errorMessage(err))
    } finally {
      setBusy((current) => {
        const next = { ...current }
        delete next[key]
        return next
      })
    }
  }

  const renderUpdateStatus = (file: ContentFile): React.JSX.Element | null => {
    const key = fileKey(file)
    if (checkingKeys[key]) {
      return (
        <p className="mt-1 flex items-center gap-1.5 text-[11px] text-muted">
          <span className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" />
          {t('content.checkingUpdates')}
        </p>
      )
    }

    const update = updates[key]
    if (!update) return null

    if (update.error) {
      return (
        <p className="mt-1 text-[11px] text-muted">
          {t('content.checkError', { error: update.error })}
        </p>
      )
    }

    if (update.hasUpdate) {
      return (
        <p className="mt-1 flex items-center gap-1 text-[11px] font-medium text-[var(--mint-strong)]">
          <CircleArrowUp size={12} />
          {update.currentVersion ? `${update.currentVersion} → ` : ''}
          {update.latestVersion}
        </p>
      )
    }

    if (update.latestVersion) {
      return (
        <p className="mt-1 flex items-center gap-1 text-[11px] text-muted">
          <CircleCheck size={12} />
          {t('content.actual', { version: update.latestVersion })}
        </p>
      )
    }

    return <p className="mt-1 text-[11px] text-muted">{t('content.fileNotFound')}</p>
  }

  return (
    <div
      className="manage-overlay animate-fade fixed inset-0 z-50 flex items-center justify-center p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="content-manager-title"
        className="manage-shell animate-pop flex max-h-[90vh] w-full max-w-[920px] flex-col overflow-hidden rounded-3xl border border-line"
      >
        <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-5">
          <div className="flex min-w-0 items-start gap-3">
            <span className="manage-icon tint-mix grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-line bg-accent-soft text-accent-ink">
              <Package size={20} />
            </span>
            <div className="min-w-0">
              <h2
                id="content-manager-title"
                className="truncate text-[18px] font-semibold text-ink"
                title={build.name}
              >
                {build.name}
              </h2>
              <p className="mt-0.5 truncate text-[11.5px] text-muted">
                {t('content.manageSubtitle', {
                  version: build.version,
                  loader: `${build.loader}${build.loaderVersion ? ` ${build.loaderVersion}` : ''}`
                })}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('content.closeAria')}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-ink"
          >
            <X size={16} />
          </button>
        </div>

        <div className="shrink-0 border-b border-line px-6 py-3">
          <div className="tint-cream flex gap-1 overflow-x-auto rounded-xl border border-line bg-surface-2 p-1">
            {tabs.map(({ id, label, Icon }) => {
              const active = tab === id
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  aria-pressed={active}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-2 text-[12.5px] font-medium transition-colors duration-150 ${
                    active
                      ? 'tint-pink border-line bg-surface text-ink shadow-[var(--shadow-card)]'
                      : 'border-transparent text-muted hover:text-ink'
                  }`}
                >
                  <Icon size={15} className={active ? 'text-accent' : 'text-muted'} />
                  {t(label)}
                </button>
              )
            })}
          </div>
        </div>

        <div className="scroll-slim min-h-0 flex-1 overflow-y-auto px-6 py-5">
          {tab === 'add' ? (
            <div key="add" className="manage-panel">
              <ContentSearch build={build} onInstalled={refresh} onNotice={onNotice} />
            </div>
          ) : (
            <div key={tab} className="manage-panel space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <div className="bento-card bento-coral p-4">
                  <p className="text-[11px] text-muted">{t('content.stats.files')}</p>
                  <p className="mt-1 text-[22px] font-semibold tabular-nums text-ink">
                    {currentFiles.length}
                  </p>
                </div>
                <div className="bento-card bento-mint p-4">
                  <p className="text-[11px] text-muted">{t('content.stats.enabled')}</p>
                  <p className="mt-1 text-[22px] font-semibold tabular-nums text-ink">
                    {enabledCount}
                  </p>
                </div>
                <div className="bento-card bento-mix p-4">
                  <p className="text-[11px] text-muted">{t('content.stats.updates')}</p>
                  <p className="mt-1 text-[22px] font-semibold tabular-nums text-[var(--mint-strong)]">
                    {updateCount}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <p className="min-w-0 truncate text-[12px] text-muted">
                  {t('content.folder')}{' '}
                  <span className="font-medium text-ink">
                    game/instances/{instanceFolder}/{folderNames[tab]}
                  </span>
                </p>
                <button
                  type="button"
                  onClick={() => void checkUpdates()}
                  disabled={
                    checking || Object.keys(checkingKeys).length > 0 || currentFiles.length === 0
                  }
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 py-2 text-[12px] font-medium text-ink transition-colors duration-150 hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <RefreshCw size={14} className={checking ? 'animate-spin' : 'text-accent'} />
                  {checking ? t('common.checking') : t('common.checkUpdates')}
                </button>
              </div>

              {error && (
                <p className="bento-card px-4 py-3 text-[12.5px] text-muted">
                  {t('content.readError', { error })}
                </p>
              )}

              {loading && (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {[0, 1, 2, 3].map((item) => (
                    <div
                      key={item}
                      className="h-[132px] animate-pulse rounded-[18px] border border-line bg-surface"
                    />
                  ))}
                </div>
              )}

              {!loading && !error && currentFiles.length === 0 && (
                <div className="bento-card tint-mint flex flex-col items-center justify-center px-6 py-12 text-center">
                  <span className="grid h-14 w-14 place-items-center rounded-2xl border border-line bg-surface-2 text-accent">
                    <Package size={26} />
                  </span>
                  <p className="mt-4 text-[14px] font-semibold text-ink">
                    {t('content.empty.title', { folder: folderNames[tab] })}
                  </p>
                  <p className="mt-1 max-w-xs text-[12px] leading-relaxed text-muted">
                    {t('content.empty.desc')}
                  </p>
                  <button
                    type="button"
                    onClick={() => setTab('add')}
                    className="btn-primary mt-4 inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-[12.5px] font-semibold text-primary-ink"
                  >
                    <Plus size={14} />
                    {t('content.tabs.add')}
                  </button>
                </div>
              )}

              {!loading && currentFiles.length > 0 && (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {currentFiles.map((file) => {
                    const key = fileKey(file)
                    const info = file.projectId ? projects[file.projectId] : null
                    const update = updates[key]
                    const working = busy[key]
                    const disabled = !file.enabled

                    return (
                      <article
                        key={key}
                        className={`bento-card flex flex-col p-4 ${disabled ? 'opacity-65' : ''}`}
                      >
                        <div className="flex items-start gap-3">
                          <span className="content-icon relative grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl border border-line bg-surface-2 text-accent">
                            <Package size={20} />
                            {info?.iconUrl && (
                              <img
                                src={info.iconUrl}
                                alt=""
                                loading="lazy"
                                className="absolute inset-0 h-full w-full object-cover"
                                onError={(event) => {
                                  event.currentTarget.style.display = 'none'
                                }}
                              />
                            )}
                          </span>

                          <div className="min-w-0 flex-1">
                            <p
                              className="truncate text-[13px] font-semibold text-ink"
                              title={file.baseName}
                            >
                              {info?.title ?? file.baseName}
                            </p>
                            <p className="mt-0.5 truncate text-[11px] text-muted">
                              {t('content.fileMeta', {
                                size: formatSize(file.size),
                                state: file.enabled
                                  ? t('content.state.enabled')
                                  : t('content.state.disabled')
                              })}
                            </p>
                            {renderUpdateStatus(file)}
                          </div>

                          <button
                            type="button"
                            onClick={() => void checkOne(file)}
                            disabled={checking || Boolean(checkingKeys[key]) || Boolean(working)}
                            aria-label={t('content.checkAria', { name: file.baseName })}
                            title={t('common.checkUpdates')}
                            className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <RefreshCw
                              size={13}
                              className={checkingKeys[key] ? 'animate-spin' : undefined}
                            />
                          </button>

                          <button
                            type="button"
                            onClick={() => setDeleteTarget(file)}
                            aria-label={t('content.deleteAria', { name: file.baseName })}
                            className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-ink"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>

                        <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-3">
                          <span className="inline-flex items-center gap-2 text-[11.5px] text-muted">
                            <button
                              type="button"
                              role="switch"
                              aria-checked={file.enabled}
                              aria-label={
                                file.enabled
                                  ? t('content.disableAria', { name: file.baseName })
                                  : t('content.enableAria', { name: file.baseName })
                              }
                              disabled={working}
                              onClick={() => void handleToggle(file)}
                              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${
                                file.enabled
                                  ? 'border-accent bg-accent'
                                  : 'border-line bg-surface-2'
                              }`}
                            >
                              <span
                                className={`ml-0.5 h-4 w-4 rounded-full bg-surface shadow-sm transition-transform duration-150 ${
                                  file.enabled ? 'translate-x-4' : 'translate-x-0'
                                }`}
                              />
                            </button>
                            {file.enabled ? t('content.active') : t('content.inactive')}
                          </span>

                          {update?.hasUpdate && (
                            <button
                              type="button"
                              onClick={() => void applyUpdate(file, update)}
                              disabled={working}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[11.5px] font-semibold text-ink transition-colors duration-150 hover:bg-surface-2 disabled:opacity-50"
                            >
                              <CircleArrowUp size={13} className="text-[var(--mint-strong)]" />
                              {working ? t('common.updating') : t('common.update')}
                            </button>
                          )}
                        </div>
                      </article>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {deleteTarget && (
        <div
          className="manage-overlay animate-fade fixed inset-0 z-[60] flex items-center justify-center p-4"
          onClick={(event) => {
            if (event.target === event.currentTarget && !deleting) setDeleteTarget(null)
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="content-delete-title"
            className="manage-shell animate-pop w-full max-w-[400px] rounded-2xl border border-line p-6"
          >
            <h2 id="content-delete-title" className="text-[17px] font-semibold text-ink">
              {t('content.delete.title')}
            </h2>
            <p className="mt-2 break-words text-[12.5px] leading-relaxed text-muted">
              {t('content.delete.desc', { name: deleteTarget.baseName })}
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
                onClick={() => void confirmDelete()}
                disabled={deleting}
                className="btn-primary rounded-xl px-4 py-2 text-[13px] font-semibold text-primary-ink disabled:opacity-50"
              >
                {deleting ? t('common.deleting') : t('common.delete')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default ContentManager
