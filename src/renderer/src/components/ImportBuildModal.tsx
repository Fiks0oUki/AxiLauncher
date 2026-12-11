import { useEffect, useMemo, useState } from 'react'
import { Boxes, Download, X } from 'lucide-react'
import type {
  Build,
  ImportFormat,
  ImportInspection,
  ImportProgress,
  ImportStage,
  LoaderVersion,
  MinecraftVersion,
  ModLoader
} from '../types'
import { useI18n } from '../i18n'

interface ImportBuildModalProps {
  archivePath: string
  onClose: () => void
  onImported: (build: Build) => void
  onNotice: (message: string | null) => void
}

const loaderOptions: ModLoader[] = ['Vanilla', 'Fabric', 'Forge', 'NeoForge', 'Quilt']

const formatKeys: Record<
  ImportFormat,
  | 'import.format.modrinth'
  | 'import.format.curseforge'
  | 'import.format.minecraft'
  | 'import.format.archive'
> = {
  modrinth: 'import.format.modrinth',
  curseforge: 'import.format.curseforge',
  minecraft: 'import.format.minecraft',
  archive: 'import.format.archive'
}

const stageKeys: Record<
  ImportStage,
  | 'import.progress.extract'
  | 'import.progress.verify'
  | 'import.progress.download'
  | 'import.progress.install'
  | 'import.progress.done'
> = {
  extract: 'import.progress.extract',
  verify: 'import.progress.verify',
  download: 'import.progress.download',
  install: 'import.progress.install',
  done: 'import.progress.done'
}

const fieldClass =
  'w-full rounded-xl border border-line bg-canvas px-3 py-2.5 text-[13px] text-ink placeholder:text-muted focus:border-accent focus:outline-none disabled:opacity-50'

const labelClass = 'mb-1.5 block text-[12px] font-medium text-ink'

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

function fileName(path: string): string {
  const parts = path.split(/[\\/]/)
  return parts[parts.length - 1] || path
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  const value = bytes / Math.pow(1024, exponent)
  return `${value.toFixed(exponent === 0 ? 0 : 1)} ${units[exponent]}`
}

function ImportBuildModal({
  archivePath,
  onClose,
  onImported,
  onNotice
}: ImportBuildModalProps): React.JSX.Element {
  const { t } = useI18n()
  const [inspection, setInspection] = useState<ImportInspection | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [name, setName] = useState('')
  const [nameTaken, setNameTaken] = useState(false)
  const [checkingName, setCheckingName] = useState(false)
  const [version, setVersion] = useState('')
  const [loader, setLoader] = useState<ModLoader>('Vanilla')
  const [loaderVersion, setLoaderVersion] = useState('')
  const [mcVersions, setMcVersions] = useState<MinecraftVersion[] | null>(null)
  const [loaderData, setLoaderData] = useState<{
    key: string
    versions: LoaderVersion[]
    error: string | null
  } | null>(null)

  const [importing, setImporting] = useState(false)
  const [importError, setImportError] = useState<string | null>(null)
  const [progress, setProgress] = useState<ImportProgress>({
    stage: 'extract',
    percent: 0,
    detail: null,
    indeterminate: true
  })

  const versionLocked = Boolean(inspection?.version)
  const loaderLocked = Boolean(inspection?.loader)

  const loaderRequestKey =
    version && !loaderLocked && loader !== 'Vanilla' ? `${loader}:${version}` : ''
  const loadingLoaders = Boolean(loaderRequestKey) && loaderData?.key !== loaderRequestKey
  const currentLoaderVersions = loaderData?.key === loaderRequestKey ? loaderData.versions : []
  const effectiveLoaderVersion = loadingLoaders ? '' : loaderVersion

  const visibleVersions = useMemo(() => {
    const list = mcVersions ?? []
    const releases = list.filter((item) => item.type === 'release')
    return releases.length > 0 ? releases : list
  }, [mcVersions])

  useEffect(() => {
    let cancelled = false

    window.api.launcher
      .inspectImport(archivePath)
      .then((result) => {
        if (cancelled) return
        setInspection(result)
        setName(result.suggestedName)
        setNameTaken(result.nameTaken)
        setVersion(result.version ?? '')
        setLoader(result.loader ?? 'Vanilla')
        setLoaderVersion(result.loaderVersion ?? '')
        setLoading(false)
      })
      .catch((error) => {
        if (cancelled) return
        setLoadError(errorMessage(error))
        setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [archivePath])

  useEffect(() => {
    return window.api.launcher.onImportProgress((next) => setProgress(next))
  }, [])

  useEffect(() => {
    if (!inspection || versionLocked) return
    let cancelled = false

    window.api.meta
      .getMinecraftVersions()
      .then((list) => {
        if (cancelled) return
        setMcVersions(list)
        setVersion((current) => {
          if (current) return current
          const latest = list.find((item) => item.type === 'release') ?? list[0]
          return latest?.id ?? ''
        })
      })
      .catch(() => {
        if (!cancelled) setMcVersions([])
      })

    return () => {
      cancelled = true
    }
  }, [inspection, versionLocked])

  useEffect(() => {
    if (!loaderRequestKey) return
    let cancelled = false
    const key = loaderRequestKey

    window.api.meta
      .getLoaderVersions(loader, version)
      .then((list) => {
        if (cancelled) return
        setLoaderData({ key, versions: list, error: null })
        const pick = list.find((item) => item.recommended)?.version ?? list[0]?.version ?? ''
        setLoaderVersion(pick)
      })
      .catch((error) => {
        if (cancelled) return
        setLoaderData({ key, versions: [], error: errorMessage(error) })
        setLoaderVersion('')
      })

    return () => {
      cancelled = true
    }
  }, [loaderRequestKey, loader, version])

  useEffect(() => {
    if (!inspection || importing) return
    const trimmed = name.trim()
    if (!trimmed) return

    let cancelled = false
    const timer = setTimeout(() => {
      setCheckingName(true)
      window.api.launcher
        .isBuildNameTaken(trimmed)
        .then((taken) => {
          if (!cancelled) setNameTaken(taken)
        })
        .catch(() => undefined)
        .finally(() => {
          if (!cancelled) setCheckingName(false)
        })
    }, 250)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [name, inspection, importing])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !importing) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, importing])

  const canImport =
    !loading &&
    !loadError &&
    Boolean(name.trim()) &&
    !nameTaken &&
    !checkingName &&
    Boolean(version) &&
    (loader === 'Vanilla' || Boolean(effectiveLoaderVersion) || loaderLocked) &&
    !loadingLoaders &&
    !importing

  const handleImport = async (): Promise<void> => {
    if (!canImport) return

    setImporting(true)
    setImportError(null)
    setProgress({ stage: 'extract', percent: 0, detail: null, indeterminate: true })

    try {
      const result = await window.api.launcher.importBuild({
        path: archivePath,
        buildName: name.trim(),
        version,
        loader,
        loaderVersion: loader === 'Vanilla' ? null : effectiveLoaderVersion
      })

      if (!result.ok || !result.build) {
        throw new Error(result.message || t('import.failed'))
      }

      onImported(result.build)
      onNotice(t('import.success', { name: result.build.name }))
      onClose()
    } catch (error) {
      setImporting(false)
      setImportError(errorMessage(error))
    }
  }

  const stageLabel = t(stageKeys[progress.stage])
  const closeDisabled = importing

  return (
    <div
      className="manage-overlay animate-fade fixed inset-0 z-50 flex items-center justify-center p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget && !closeDisabled) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-title"
        className="manage-shell manage-panel max-h-[90vh] w-full max-w-[480px] overflow-y-auto rounded-2xl border border-line p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3">
            <span className="tint-pink grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-line bg-surface-2 text-accent">
              <Download size={18} />
            </span>
            <div className="min-w-0">
              <h2 id="import-title" className="text-[17px] font-semibold text-ink">
                {t('import.title')}
              </h2>
              <p className="mt-1 text-[12px] text-muted">{t('import.subtitle')}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={closeDisabled}
            aria-label={t('common.close')}
            className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-ink disabled:opacity-40"
          >
            <X size={15} />
          </button>
        </div>

        <div className="bento-card bento-mint mt-4 flex items-center gap-2.5 px-3.5 py-2.5">
          <Boxes size={15} className="shrink-0 text-accent" />
          <div className="min-w-0">
            <p className="truncate text-[12.5px] font-medium text-ink">{fileName(archivePath)}</p>
            {inspection && (
              <p className="mt-0.5 text-[11px] text-muted">
                {t(formatKeys[inspection.format])} ·{' '}
                {t('import.fileCount', { count: inspection.fileCount })} ·{' '}
                {formatBytes(inspection.archiveSize)}
              </p>
            )}
          </div>
        </div>

        {loading && <p className="mt-5 text-[13px] text-muted">{t('import.loading')}</p>}

        {loadError && (
          <p className="mt-5 rounded-xl border border-line bg-surface-2 px-3.5 py-3 text-[12.5px] leading-relaxed text-muted">
            {loadError}
          </p>
        )}

        {importing && (
          <div className="mt-5">
            <div className="flex items-center justify-between gap-3">
              <p className="text-[13px] font-medium text-ink">{stageLabel}</p>
              {!progress.indeterminate && (
                <span className="text-[11.5px] tabular-nums text-muted">{progress.percent}%</span>
              )}
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2">
              {progress.indeterminate ? (
                <div className="import-indeterminate h-full w-1/3 rounded-full" />
              ) : (
                <div
                  className="progress-fill h-full origin-left rounded-full transition-transform duration-300"
                  style={{ transform: `scaleX(${Math.max(progress.percent, 0) / 100})` }}
                />
              )}
            </div>
            {progress.stage === 'extract' && progress.totalBytes ? (
              <p className="mt-1.5 text-right text-[11px] tabular-nums text-muted">
                {formatBytes(progress.processedBytes ?? 0)} / {formatBytes(progress.totalBytes)}
              </p>
            ) : (
              progress.detail && (
                <p className="mt-1.5 text-right text-[11px] tabular-nums text-muted">
                  {progress.detail}
                </p>
              )
            )}
            {importError && (
              <p className="mt-3 text-[12px] leading-relaxed text-ink">{importError}</p>
            )}
          </div>
        )}

        {!loading && !loadError && inspection && !importing && (
          <div className="mt-5 space-y-3.5">
            <div>
              <label htmlFor="import-name" className={labelClass}>
                {t('import.name')}
              </label>
              <input
                id="import-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={t('buildModal.namePlaceholder')}
                maxLength={40}
                className={fieldClass}
              />
              {nameTaken && (
                <p className="mt-1.5 text-[11px] text-accent">{t('import.nameTaken')}</p>
              )}
            </div>

            {!versionLocked ? (
              <>
                <div>
                  <label htmlFor="import-version" className={labelClass}>
                    {t('import.version')}
                  </label>
                  <select
                    id="import-version"
                    value={version}
                    onChange={(event) => setVersion(event.target.value)}
                    disabled={!mcVersions}
                    className={fieldClass}
                  >
                    {!mcVersions && <option value="">{t('buildModal.loadingVersions')}</option>}
                    {visibleVersions.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.id}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="import-loader" className={labelClass}>
                      {t('import.loader')}
                    </label>
                    <select
                      id="import-loader"
                      value={loader}
                      onChange={(event) => setLoader(event.target.value as ModLoader)}
                      className={fieldClass}
                    >
                      {loaderOptions.map((item) => (
                        <option key={item} value={item}>
                          {item}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="import-loader-version" className={labelClass}>
                      {t('import.loaderVersion')}
                    </label>
                    <select
                      id="import-loader-version"
                      value={effectiveLoaderVersion}
                      onChange={(event) => setLoaderVersion(event.target.value)}
                      disabled={
                        loader === 'Vanilla' || loadingLoaders || !currentLoaderVersions.length
                      }
                      className={fieldClass}
                    >
                      {loader === 'Vanilla' && (
                        <option value="">{t('buildModal.notRequired')}</option>
                      )}
                      {loader !== 'Vanilla' && loadingLoaders && (
                        <option value="">{t('buildModal.loading')}</option>
                      )}
                      {loader !== 'Vanilla' && !loadingLoaders && !currentLoaderVersions.length && (
                        <option value="">{t('buildModal.noVersions')}</option>
                      )}
                      {currentLoaderVersions.map((item) => (
                        <option key={item.version} value={item.version}>
                          {item.version}
                          {item.recommended ? t('buildModal.recommended') : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <p className="text-[11px] leading-relaxed text-muted">{t('import.metaHint')}</p>
              </>
            ) : (
              <div className="flex flex-wrap gap-2">
                <span className="badge-mint rounded-full px-2.5 py-1 text-[11.5px] font-medium">
                  Minecraft {version}
                </span>
                <span className="badge-mint rounded-full px-2.5 py-1 text-[11.5px] font-medium">
                  {loader}
                  {loaderVersion ? ` ${loaderVersion}` : ''}
                </span>
              </div>
            )}

            {importError && (
              <p className="text-[11.5px] leading-relaxed text-muted">{importError}</p>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-line px-4 py-2 text-[13px] font-medium text-ink transition-colors duration-150 hover:bg-surface-2"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={() => void handleImport()}
                disabled={!canImport}
                className="btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-[13px] font-semibold text-primary-ink disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Download size={14} />
                {t('import.start')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default ImportBuildModal
