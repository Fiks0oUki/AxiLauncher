import { useEffect, useMemo, useState } from 'react'
import { X } from 'lucide-react'
import type { Build, CreateBuildInput, LoaderVersion, MinecraftVersion, ModLoader } from '../types'
import { useI18n } from '../i18n'

interface BuildModalProps {
  onClose: () => void
  onCreate: (input: CreateBuildInput) => Promise<Build>
}

const loaderOptions: ModLoader[] = ['Vanilla', 'Fabric', 'Forge', 'NeoForge', 'Quilt']

const fieldClass =
  'w-full rounded-xl border border-line bg-canvas px-3 py-2.5 text-[13px] text-ink placeholder:text-muted focus:border-accent focus:outline-none disabled:opacity-50'

const labelClass = 'mb-1.5 block text-[12px] font-medium text-ink'

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

function BuildModal({ onClose, onCreate }: BuildModalProps): React.JSX.Element {
  const { t } = useI18n()
  const [name, setName] = useState('')
  const [mcVersions, setMcVersions] = useState<MinecraftVersion[] | null>(null)
  const [releasesOnly, setReleasesOnly] = useState(true)
  const [mcVersion, setMcVersion] = useState('')
  const [loader, setLoader] = useState<ModLoader>('Vanilla')
  const [loaderData, setLoaderData] = useState<{
    key: string
    versions: LoaderVersion[]
    error: string | null
  } | null>(null)
  const [loaderVersion, setLoaderVersion] = useState('')
  const [metaError, setMetaError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const loaderRequestKey = loader === 'Vanilla' ? '' : `${loader}:${mcVersion}`
  const loadingLoaders = Boolean(loaderRequestKey) && loaderData?.key !== loaderRequestKey
  const currentLoaderVersions = loaderData?.key === loaderRequestKey ? loaderData.versions : []
  const loaderError = loaderData?.key === loaderRequestKey ? loaderData.error : null
  const effectiveLoaderVersion = loadingLoaders ? '' : loaderVersion

  useEffect(() => {
    let cancelled = false
    window.api.meta
      .getMinecraftVersions()
      .then((list) => {
        if (cancelled) return
        setMcVersions(list)
        const latest = list.find((version) => version.type === 'release') ?? list[0]
        setMcVersion((current) => current || latest?.id || '')
      })
      .catch((error) => {
        if (!cancelled) setMetaError(errorMessage(error))
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!loaderRequestKey) return

    let cancelled = false
    const key = loaderRequestKey

    window.api.meta
      .getLoaderVersions(loader, mcVersion)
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
  }, [loaderRequestKey, loader, mcVersion])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const visibleVersions = useMemo(
    () => (mcVersions ?? []).filter((version) => !releasesOnly || version.type === 'release'),
    [mcVersions, releasesOnly]
  )

  const toggleReleasesOnly = (value: boolean): void => {
    setReleasesOnly(value)
    if (value && mcVersions) {
      const releases = mcVersions.filter((version) => version.type === 'release')
      if (!releases.some((version) => version.id === mcVersion)) {
        setMcVersion(releases[0]?.id ?? '')
      }
    }
  }

  const canSubmit =
    Boolean(name.trim()) &&
    Boolean(mcVersion) &&
    (loader === 'Vanilla' || Boolean(effectiveLoaderVersion)) &&
    !loadingLoaders &&
    !submitting

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    if (!canSubmit) return

    setSubmitting(true)
    setSubmitError(null)
    try {
      await onCreate({
        name: name.trim(),
        version: mcVersion,
        loader,
        loaderVersion: loader === 'Vanilla' ? null : effectiveLoaderVersion
      })
      onClose()
    } catch (error) {
      setSubmitError(errorMessage(error))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      className="animate-fade fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-build-title"
        className="panel-pop animate-pop max-h-[90vh] w-full max-w-[460px] overflow-y-auto rounded-2xl border border-line p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="new-build-title" className="text-[17px] font-semibold text-ink">
              {t('buildModal.title')}
            </h2>
            <p className="mt-1 text-[12px] text-muted">{t('buildModal.subtitle')}</p>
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

        <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
          <div>
            <label htmlFor="build-name" className={labelClass}>
              {t('buildModal.name')}
            </label>
            <input
              id="build-name"
              autoFocus
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={t('buildModal.namePlaceholder')}
              maxLength={40}
              className={fieldClass}
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="build-version" className="block text-[12px] font-medium text-ink">
                {t('buildModal.version')}
              </label>
              <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted">
                <input
                  type="checkbox"
                  checked={releasesOnly}
                  onChange={(event) => toggleReleasesOnly(event.target.checked)}
                  className="h-3.5 w-3.5 accent-accent"
                />
                {t('buildModal.releasesOnly')}
              </label>
            </div>
            <select
              id="build-version"
              value={mcVersion}
              onChange={(event) => setMcVersion(event.target.value)}
              disabled={!mcVersions}
              className={fieldClass}
            >
              {!mcVersions && <option value="">{t('buildModal.loadingVersions')}</option>}
              {visibleVersions.map((version) => (
                <option key={version.id} value={version.id}>
                  {version.id}
                </option>
              ))}
            </select>
            {metaError && <p className="mt-1.5 text-[11px] text-muted">{metaError}</p>}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="build-loader" className={labelClass}>
                {t('buildModal.loader')}
              </label>
              <select
                id="build-loader"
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
              <label htmlFor="build-loader-version" className={labelClass}>
                {t('buildModal.loaderVersion')}
              </label>
              <select
                id="build-loader-version"
                value={effectiveLoaderVersion}
                onChange={(event) => setLoaderVersion(event.target.value)}
                disabled={loader === 'Vanilla' || loadingLoaders || !currentLoaderVersions.length}
                className={fieldClass}
              >
                {loader === 'Vanilla' && <option value="">{t('buildModal.notRequired')}</option>}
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

          {loaderError && (
            <p className="text-[11px] leading-relaxed text-muted">
              {t('buildModal.loaderError', { error: loaderError })}
            </p>
          )}
          {submitError && <p className="text-[11px] leading-relaxed text-muted">{submitError}</p>}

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
              {submitting ? t('buildModal.creating') : t('buildModal.create')}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export default BuildModal
