import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Boxes, Check, Package, Palette, Plus, Search, Sparkles } from 'lucide-react'
import type {
  Build,
  ContentType,
  InstalledEntry,
  ModrinthHit,
  ModrinthSearchParams
} from '../types'
import { useI18n } from '../i18n'

interface ModrinthViewProps {
  builds: Build[]
  build: Build | null
  onSelectBuild: (id: string) => void
  onGoToBuilds: () => void
  onBuildsChanged: () => Promise<void>
  onNotice: (message: string | null) => void
}

const categories = [
  { id: 'mod', label: 'modrinth.cat.mods', Icon: Package },
  { id: 'shader', label: 'modrinth.cat.shaders', Icon: Sparkles },
  { id: 'resourcepack', label: 'modrinth.cat.resourcepacks', Icon: Palette },
  { id: 'modpack', label: 'modrinth.cat.modpacks', Icon: Boxes }
] as const

const folderHints: Record<ContentType, string> = {
  mod: '/mods/',
  shader: '/shaderpacks/',
  resourcepack: '/resourcepacks/',
  modpack: ''
}

interface SearchResults {
  key: string
  hits: ModrinthHit[]
  error: string | null
  hasMore: boolean
}

type InstallState = 'working' | 'done'

const cardTints = ['tint-mint', 'tint-pink', 'tint-green', 'tint-cream'] as const

const PAGE_SIZE = 24

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

function ModrinthView({
  builds,
  build,
  onSelectBuild,
  onGoToBuilds,
  onBuildsChanged,
  onNotice
}: ModrinthViewProps): React.JSX.Element {
  const { t } = useI18n()
  const [category, setCategory] = useState<ContentType>('mod')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchResults | null>(null)
  const [installed, setInstalled] = useState<InstalledEntry[]>([])
  const [statuses, setStatuses] = useState<Record<string, InstallState>>({})

  const buildId = build?.id ?? null
  const buildVersion = build?.version ?? null
  const buildLoader = build?.loader ?? null

  const activeCategory = categories.find((item) => item.id === category) ?? categories[0]
  const requestKey = buildId
    ? `${buildId}|${buildVersion}|${buildLoader}|${category}|${query.trim()}`
    : ''

  const loading = Boolean(requestKey) && results?.key !== requestKey
  const hits = results?.key === requestKey ? results.hits : []
  const error = results?.key === requestKey ? results.error : null
  const hasMore = results?.key === requestKey ? results.hasMore : false
  const modsBlocked = buildLoader === 'Vanilla' && category === 'mod'

  useEffect(() => {
    if (!buildId || !buildVersion) return
    let cancelled = false
    const key = requestKey

    if (modsBlocked) {
      return () => {
        cancelled = true
      }
    }

    const timer = setTimeout(() => {
      const params: ModrinthSearchParams = {
        query: query.trim(),
        projectType: category,
        gameVersion: buildVersion,
        loader: buildLoader,
        limit: PAGE_SIZE,
        offset: 0
      }

      window.api.catalog
        .search(params)
        .then((list) => {
          if (!cancelled) {
            setResults({ key, hits: list, error: null, hasMore: list.length === PAGE_SIZE })
          }
        })
        .catch((err) => {
          if (!cancelled) setResults({ key, hits: [], error: errorMessage(err), hasMore: false })
        })
    }, 300)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [requestKey, buildId, buildVersion, buildLoader, category, query, modsBlocked])

  const [loadingMore, setLoadingMore] = useState(false)
  const sentinelRef = useRef<HTMLDivElement | null>(null)

  const loadMore = useCallback(() => {
    if (!buildId || !buildVersion) return
    if (!results || results.key !== requestKey) return
    if (results.error || !results.hasMore || loadingMore) return

    const key = requestKey
    const offset = results.hits.length
    setLoadingMore(true)

    const params: ModrinthSearchParams = {
      query: query.trim(),
      projectType: category,
      gameVersion: buildVersion,
      loader: buildLoader,
      limit: PAGE_SIZE,
      offset
    }

    window.api.catalog
      .search(params)
      .then((list) => {
        setResults((current) => {
          if (!current || current.key !== key) return current
          const seen = new Set(current.hits.map((hit) => hit.projectId))
          const merged = [...current.hits, ...list.filter((hit) => !seen.has(hit.projectId))]
          return { ...current, hits: merged, hasMore: list.length === PAGE_SIZE }
        })
      })
      .catch(() => undefined)
      .finally(() => setLoadingMore(false))
  }, [buildId, buildVersion, buildLoader, category, query, requestKey, results, loadingMore])

  useEffect(() => {
    const node = sentinelRef.current
    if (!node) return

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) loadMore()
      },
      { rootMargin: '400px 0px' }
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [loadMore])

  useEffect(() => {
    if (!buildId) return
    let cancelled = false
    window.api.launcher
      .getInstalled(buildId)
      .then((list) => {
        if (!cancelled) setInstalled(list)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [buildId])

  const installedKeys = useMemo(
    () => new Set(installed.map((entry) => `${entry.kind}:${entry.projectId}`)),
    [installed]
  )

  const handleInstall = async (hit: ModrinthHit): Promise<void> => {
    if (!build) return
    if (hit.projectType === 'mod' && build.loader === 'Vanilla') {
      onNotice(t('modrinth.notice.modLoaderOnly'))
      return
    }
    setStatuses((current) => ({ ...current, [hit.projectId]: 'working' }))

    try {
      const file = await window.api.catalog.resolveFile({
        projectId: hit.projectId,
        projectType: hit.projectType,
        gameVersion: build.version,
        loader: hit.projectType === 'mod' || hit.projectType === 'modpack' ? build.loader : null
      })

      if (!file) {
        throw new Error(t('modrinth.notice.noVersion'))
      }

      if (hit.projectType === 'modpack') {
        const result = await window.api.catalog.installModpack({
          buildName: hit.title,
          url: file.url,
          filename: file.filename
        })
        if (!result.ok) throw new Error(result.message || t('modrinth.notice.modpackFailed'))
        setStatuses((current) => ({ ...current, [hit.projectId]: 'done' }))
        await onBuildsChanged()
        onNotice(t('modrinth.notice.modpackAdded', { name: hit.title }))
      } else {
        await window.api.catalog.download({
          buildId: build.id,
          projectId: hit.projectId,
          kind: hit.projectType,
          url: file.url,
          filename: file.filename
        })
        const list = await window.api.launcher.getInstalled(build.id)
        setInstalled(list)
        setStatuses((current) => ({ ...current, [hit.projectId]: 'done' }))
        onNotice(t('modrinth.notice.installed', { name: hit.title }))
      }
    } catch (err) {
      setStatuses((current) => {
        const next = { ...current }
        delete next[hit.projectId]
        return next
      })
      onNotice(errorMessage(err))
    }
  }

  if (!build) {
    return (
      <div>
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight text-ink">
            {t('modrinth.title')}
          </h1>
          <p className="mt-1 text-[13px] text-muted">{t('modrinth.subtitle')}</p>
        </div>

        <div className="panel tint-mix mt-8 flex min-h-[52vh] flex-col items-center justify-center rounded-3xl border border-dashed border-line px-6 py-14 text-center">
          <span className="grid h-16 w-16 place-items-center rounded-2xl border border-line bg-surface-2 text-accent">
            <Boxes size={30} />
          </span>
          <h2 className="mt-5 text-[18px] font-semibold text-ink">
            {t('modrinth.createFirst.title')}
          </h2>
          <p className="mt-2 max-w-sm text-[13px] leading-relaxed text-muted">
            {t('modrinth.createFirst.desc')}
          </p>
          <button
            type="button"
            onClick={onGoToBuilds}
            className="btn-primary mt-6 inline-flex h-11 items-center gap-2 rounded-xl px-5 text-[13.5px] font-semibold text-primary-ink"
          >
            {t('modrinth.goToBuilds')}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div>
      <div>
        <h1 className="text-[26px] font-semibold tracking-tight text-ink">{t('modrinth.title')}</h1>
        <p className="mt-1 text-[13px] text-muted">{t('modrinth.subtitle')}</p>
      </div>

      <div className="mt-5 flex flex-col gap-4 lg:flex-row lg:items-start">
        <aside className="lg:w-60 lg:shrink-0">
          <div className="panel tint-cream rounded-2xl border border-line p-3">
            <p className="px-1 pb-2 text-[11px] text-muted">{t('modrinth.selectBuild')}</p>
            <div className="scroll-slim flex flex-col gap-1 lg:max-h-[56vh] lg:overflow-y-auto">
              {builds.map((item) => {
                const active = item.id === build.id
                const vanilla = item.loader === 'Vanilla'
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectBuild(item.id)}
                    aria-pressed={active}
                    className={`flex w-full flex-col items-start gap-0.5 rounded-xl border px-3 py-2 text-left transition-colors duration-150 ${
                      active
                        ? 'tint-mint border-line-strong bg-surface text-ink shadow-[var(--shadow-card)]'
                        : 'border-transparent text-muted hover:bg-surface-2 hover:text-ink'
                    }`}
                  >
                    <span className="flex w-full items-center gap-1.5">
                      <Boxes size={14} className={active ? 'text-accent' : 'text-muted'} />
                      <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium">
                        {item.name}
                      </span>
                    </span>
                    <span className="pl-[22px] text-[10.5px] text-muted">
                      {item.version} · {vanilla ? t('modrinth.noMods') : item.loader}
                    </span>
                  </button>
                )
              })}
            </div>
            <button
              type="button"
              onClick={onGoToBuilds}
              className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-line bg-surface px-2.5 py-2 text-[12px] font-medium text-ink transition-colors duration-150 hover:bg-surface-2"
            >
              <Plus size={14} className="text-accent" />
              {t('modrinth.newBuild')}
            </button>
          </div>
        </aside>

        <div className="min-w-0 flex-1">
          <div className="panel tint-mint flex items-center justify-between gap-4 rounded-2xl border border-line px-4 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="tint-pink grid h-8 w-8 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-ink">
                <Boxes size={15} />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] text-muted">{t('modrinth.installTo')}</p>
                <p className="truncate text-[13px] font-medium text-ink">
                  {build.name} · {build.version} {build.loader}
                </p>
              </div>
            </div>
            <span className="shrink-0 rounded-full border border-line px-2.5 py-1 text-[11px] text-muted">
              {category === 'modpack' ? t('modrinth.folderModpack') : folderHints[category]}
            </span>
          </div>

          <div className="tint-cream mt-5 flex flex-wrap gap-1 rounded-xl border border-line bg-surface-2 p-1">
            {categories.map(({ id, label: labelKey, Icon }) => {
              const active = category === id
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setCategory(id)}
                  aria-pressed={active}
                  className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-[12.5px] font-medium transition-colors duration-150 ${
                    active
                      ? 'tint-pink border-line bg-surface text-ink shadow-[var(--shadow-card)]'
                      : 'border-transparent text-muted hover:text-ink'
                  }`}
                >
                  <Icon size={15} className={active ? 'text-accent' : 'text-muted'} />
                  {t(labelKey)}
                </button>
              )
            })}
          </div>

          {modsBlocked ? (
            <div className="panel tint-cream mt-4 rounded-2xl border border-dashed border-line px-6 py-10 text-center">
              <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl border border-line bg-surface-2 text-accent">
                <Boxes size={22} />
              </span>
              <p className="mt-4 text-[14px] font-semibold text-ink">
                {t('modrinth.modsBlocked.title')}
              </p>
              <p className="mx-auto mt-1 max-w-md text-[12.5px] leading-relaxed text-muted">
                {t('modrinth.modsBlocked.desc', { name: build.name })}
              </p>
              <div className="mt-4 flex justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setCategory('shader')}
                  className="rounded-xl border border-line bg-surface px-3.5 py-2 text-[12.5px] font-medium text-ink transition-colors duration-150 hover:bg-surface-2"
                >
                  {t('modrinth.viewShaders')}
                </button>
                <button
                  type="button"
                  onClick={() => setCategory('resourcepack')}
                  className="rounded-xl border border-line bg-surface px-3.5 py-2 text-[12.5px] font-medium text-ink transition-colors duration-150 hover:bg-surface-2"
                >
                  {t('modrinth.resourcepacks')}
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="relative mt-4 max-w-md">
                <Search
                  size={16}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
                />
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={t('modrinth.search', {
                    category: t(activeCategory.label).toLowerCase()
                  })}
                  spellCheck={false}
                  className="w-full rounded-xl border border-line bg-surface py-2.5 pl-9 pr-3 text-[13px] text-ink placeholder:text-muted focus:border-accent focus:outline-none"
                />
              </div>

              {error && (
                <p className="panel mt-6 rounded-xl border border-line px-4 py-3 text-[12.5px] text-muted">
                  {t('modrinth.fetchError', { error })}
                </p>
              )}

              {loading && !error && (
                <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
                  {[0, 1, 2].map((item) => (
                    <div
                      key={item}
                      className="h-[188px] animate-pulse rounded-2xl border border-line bg-surface"
                    />
                  ))}
                </div>
              )}

              {!loading && !error && hits.length === 0 && (
                <div className="panel mt-8 rounded-2xl border border-dashed border-line px-6 py-10 text-center">
                  <p className="text-[13px] text-muted">{t('modrinth.empty')}</p>
                </div>
              )}

              {!loading && hits.length > 0 && (
                <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
                  {hits.map((hit, index) => {
                    const installedKey = `${hit.projectType}:${hit.projectId}`
                    const state = statuses[hit.projectId]
                    const done = state === 'done' || installedKeys.has(installedKey)
                    const working = state === 'working'

                    return (
                      <article
                        key={hit.projectId}
                        className={`panel panel-hover ${cardTints[index % cardTints.length]} flex flex-col rounded-2xl border border-line p-4`}
                      >
                        <div className="flex items-start gap-3">
                          <span className="relative grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-xl border border-line bg-surface-2 text-accent">
                            <Package size={20} />
                            {hit.iconUrl && (
                              <img
                                src={hit.iconUrl}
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
                            <h2 className="truncate text-[15px] font-semibold text-ink">
                              {hit.title}
                            </h2>
                            <p className="mt-0.5 text-[11px] text-muted">
                              Minecraft {build.version}
                            </p>
                          </div>
                        </div>

                        <p className="mt-3 flex-1 text-[12.5px] leading-relaxed text-muted">
                          {hit.description}
                        </p>

                        <button
                          type="button"
                          onClick={() => handleInstall(hit)}
                          disabled={working || done}
                          className={`mt-4 inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-[12.5px] font-medium transition-colors duration-150 disabled:cursor-not-allowed ${
                            done
                              ? 'badge-mint-solid'
                              : working
                                ? 'border border-line bg-surface-2 text-muted'
                                : 'border border-line bg-transparent text-ink hover:bg-surface-2'
                          }`}
                        >
                          {done ? (
                            <>
                              <Check size={14} strokeWidth={3} />
                              {t('common.installed')}
                            </>
                          ) : working ? (
                            <>
                              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
                              {t('modrinth.installing')}
                            </>
                          ) : (
                            t('modrinth.install')
                          )}
                        </button>
                      </article>
                    )
                  })}
                </div>
              )}

              {!loading && !error && hits.length > 0 && (
                <div ref={sentinelRef} className="mt-6 flex min-h-10 items-center justify-center">
                  {loadingMore ? (
                    <span className="flex items-center gap-2 text-[12.5px] text-muted">
                      <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
                      {t('common.loading')}
                    </span>
                  ) : hasMore ? (
                    <span className="text-[12px] text-muted">{t('modrinth.scrollMore')}</span>
                  ) : (
                    <span className="text-[12px] text-muted">{t('modrinth.allResults')}</span>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export default ModrinthView
