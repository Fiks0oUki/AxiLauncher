import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Package, Palette, Search, Sparkles } from 'lucide-react'
import type { Build, InstallableKind, ModrinthHit, ModrinthSearchParams } from '../types'
import { useI18n } from '../i18n'

interface ContentSearchProps {
  build: Build
  onInstalled: () => Promise<void>
  onNotice: (message: string | null) => void
}

const categories = [
  { id: 'mod', label: 'content.tabs.mods', Icon: Package },
  { id: 'shader', label: 'content.tabs.shaders', Icon: Sparkles },
  { id: 'resourcepack', label: 'content.tabs.resourcepacks', Icon: Palette }
] as const

const cardTints = ['tint-mint', 'tint-pink', 'tint-green', 'tint-cream'] as const

const PAGE_SIZE = 18

interface SearchResults {
  key: string
  hits: ModrinthHit[]
  error: string | null
  hasMore: boolean
}

type InstallState = 'working' | 'done'

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

function ContentSearch({ build, onInstalled, onNotice }: ContentSearchProps): React.JSX.Element {
  const { t } = useI18n()
  const modsBlocked = build.loader === 'Vanilla'
  const [category, setCategory] = useState<InstallableKind>(() =>
    build.loader === 'Vanilla' ? 'shader' : 'mod'
  )
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchResults | null>(null)
  const [statuses, setStatuses] = useState<Record<string, InstallState>>({})

  const availableCategories = modsBlocked
    ? categories.filter((item) => item.id !== 'mod')
    : categories

  const requestKey = `${build.id}|${build.version}|${build.loader}|${category}|${query.trim()}`
  const loading = results?.key !== requestKey
  const hits = results?.key === requestKey ? results.hits : []
  const error = results?.key === requestKey ? results.error : null
  const hasMore = results?.key === requestKey ? results.hasMore : false

  useEffect(() => {
    let cancelled = false
    const key = requestKey

    if (category === 'mod' && modsBlocked) {
      return () => {
        cancelled = true
      }
    }

    const timer = setTimeout(() => {
      const params: ModrinthSearchParams = {
        query: query.trim(),
        projectType: category,
        gameVersion: build.version,
        loader: build.loader,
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
  }, [requestKey, query, category, build.version, build.loader, modsBlocked])

  const [loadingMore, setLoadingMore] = useState(false)
  const sentinelRef = useRef<HTMLDivElement | null>(null)

  const loadMore = useCallback(() => {
    if (!results || results.key !== requestKey) return
    if (results.error || !results.hasMore || loadingMore) return

    const key = requestKey
    const offset = results.hits.length
    setLoadingMore(true)

    const params: ModrinthSearchParams = {
      query: query.trim(),
      projectType: category,
      gameVersion: build.version,
      loader: build.loader,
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
  }, [requestKey, query, category, build.version, build.loader, results, loadingMore])

  useEffect(() => {
    const node = sentinelRef.current
    if (!node) return

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) loadMore()
      },
      { rootMargin: '300px 0px' }
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [loadMore])

  const handleInstall = async (hit: ModrinthHit): Promise<void> => {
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
        loader: hit.projectType === 'mod' ? build.loader : null
      })

      if (!file) throw new Error(t('contentSearch.noVersion'))

      await window.api.catalog.download({
        buildId: build.id,
        projectId: hit.projectId,
        kind: hit.projectType as InstallableKind,
        url: file.url,
        filename: file.filename
      })

      setStatuses((current) => ({ ...current, [hit.projectId]: 'done' }))
      await onInstalled()
      onNotice(t('modrinth.notice.installed', { name: hit.title }))
    } catch (err) {
      setStatuses((current) => {
        const next = { ...current }
        delete next[hit.projectId]
        return next
      })
      onNotice(errorMessage(err))
    }
  }

  return (
    <div className="space-y-4">
      <div className="bento-card bento-mint p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search
              size={15}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
            />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('contentSearch.search', {
                category: t(
                  availableCategories.find((item) => item.id === category)?.label ??
                    'content.tabs.mods'
                ).toLowerCase()
              })}
              spellCheck={false}
              className="w-full rounded-xl border border-line bg-surface py-2.5 pl-9 pr-3 text-[13px] text-ink placeholder:text-muted focus:border-accent focus:outline-none"
            />
          </div>
          <div className="flex gap-1 rounded-xl border border-line bg-surface p-1">
            {availableCategories.map(({ id, label: labelKey, Icon }) => {
              const active = category === id
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setCategory(id)}
                  aria-pressed={active}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-medium transition-colors duration-150 ${
                    active
                      ? 'tint-pink bg-accent-soft text-accent-ink'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  <Icon size={14} />
                  {t(labelKey)}
                </button>
              )
            })}
          </div>
        </div>
      </div>

      {modsBlocked && (
        <p className="bento-card tint-cream px-4 py-2.5 text-[12px] leading-relaxed text-muted">
          {t('contentSearch.vanillaBlocked')}
        </p>
      )}

      {error && (
        <p className="bento-card px-4 py-3 text-[12.5px] text-muted">
          {t('modrinth.fetchError', { error })}
        </p>
      )}

      {loading && !error && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {[0, 1, 2, 3].map((item) => (
            <div
              key={item}
              className="h-[132px] animate-pulse rounded-[18px] border border-line bg-surface"
            />
          ))}
        </div>
      )}

      {!loading && !error && hits.length === 0 && (
        <div className="bento-card tint-green px-5 py-10 text-center text-[13px] text-muted">
          {t('contentSearch.empty')}
        </div>
      )}

      {!loading && hits.length > 0 && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {hits.map((hit, index) => {
            const state = statuses[hit.projectId]
            const done = state === 'done'
            const working = state === 'working'

            return (
              <article
                key={hit.projectId}
                className={`bento-card ${cardTints[index % cardTints.length]} flex flex-col p-4`}
              >
                <div className="flex items-start gap-3">
                  <span className="content-icon relative grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-xl border border-line bg-surface-2 text-accent">
                    <Package size={18} />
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
                    <h3 className="truncate text-[13.5px] font-semibold text-ink">{hit.title}</h3>
                    <p className="mt-0.5 text-[11px] text-muted">Minecraft {build.version}</p>
                  </div>
                </div>

                <p className="mt-2.5 line-clamp-2 flex-1 text-[12px] leading-relaxed text-muted">
                  {hit.description}
                </p>

                <button
                  type="button"
                  onClick={() => void handleInstall(hit)}
                  disabled={working || done}
                  className={`mt-3 inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-[12px] font-medium transition-colors duration-150 disabled:cursor-not-allowed ${
                    done
                      ? 'badge-mint-solid'
                      : working
                        ? 'border border-line bg-surface-2 text-muted'
                        : 'border border-line bg-surface text-ink hover:bg-surface-2'
                  }`}
                >
                  {done ? (
                    <>
                      <Check size={13} strokeWidth={3} />
                      {t('common.installed')}
                    </>
                  ) : working ? (
                    <>
                      <span className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" />
                      {t('common.loading')}
                    </>
                  ) : (
                    t('contentSearch.installToBuild')
                  )}
                </button>
              </article>
            )
          })}
        </div>
      )}

      {!loading && !error && hits.length > 0 && (
        <div ref={sentinelRef} className="flex min-h-9 items-center justify-center">
          {loadingMore ? (
            <span className="flex items-center gap-2 text-[12px] text-muted">
              <span className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" />
              {t('common.loading')}
            </span>
          ) : hasMore ? (
            <span className="text-[11.5px] text-muted">{t('modrinth.scrollMore')}</span>
          ) : (
            <span className="text-[11.5px] text-muted">{t('modrinth.allResults')}</span>
          )}
        </div>
      )}
    </div>
  )
}

export default ContentSearch
