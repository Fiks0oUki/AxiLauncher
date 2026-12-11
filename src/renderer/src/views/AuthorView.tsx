import { useEffect, useRef, useState } from 'react'
import {
  Check,
  Copy,
  Gauge,
  MemoryStick,
  PackageCheck,
  ShieldCheck,
  Star,
  type LucideIcon
} from 'lucide-react'
import authorContent from '../assets/data/author-content.json'
import { useI18n } from '../i18n'

const recommendationIcons: LucideIcon[] = [Gauge, MemoryStick, PackageCheck, ShieldCheck]
const recommendationTints = ['tint-mint', 'tint-cream', 'tint-pink', 'tint-green']
const recommendationSpans = ['md:col-span-3', 'md:col-span-3', 'md:col-span-2', 'md:col-span-4']
const serverTints = ['tint-mint', 'tint-pink']
const serverSpans = ['md:col-span-3', 'md:col-span-2']

function ServerCard({
  name,
  description,
  tint,
  span
}: {
  name: string
  description: string
  tint: string
  span: string
}): React.JSX.Element {
  const { t } = useI18n()
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current)
    }
  }, [])

  const copyName = async (): Promise<void> => {
    try {
      await window.api.clipboard.writeText(name)
      setCopied(true)
      if (timerRef.current) window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => setCopied(false), 1600)
    } catch {
      setCopied(false)
    }
  }

  return (
    <article className={`bento-card ${tint} ${span} flex flex-col p-5 sm:p-6`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-2 px-2.5 py-1 text-[11px] font-medium text-muted">
            <Star size={12} className="text-accent" />
            {t('author.serverBadge')}
          </span>
          <h3 className="mt-3 truncate text-[20px] font-semibold tracking-tight text-ink">
            {name}
          </h3>
        </div>
      </div>

      <p className="mt-2 text-[13px] leading-relaxed text-muted">{description}</p>

      <button
        type="button"
        onClick={() => void copyName()}
        className="mt-5 inline-flex w-fit items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-[12.5px] font-medium text-ink transition-colors duration-150 hover:bg-surface-2"
      >
        {copied ? (
          <Check size={14} className="text-accent" />
        ) : (
          <Copy size={14} className="text-accent" />
        )}
        {copied ? t('author.copied') : t('author.copy')}
      </button>
    </article>
  )
}

function AuthorView(): React.JSX.Element {
  const { t } = useI18n()

  return (
    <div>
      <div>
        <h1 className="text-[26px] font-semibold tracking-tight text-ink">{t('author.title')}</h1>
        <p className="mt-1 max-w-2xl text-[13px] text-muted">{t('author.subtitle')}</p>
      </div>

      <section className="mt-7">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className="text-[16px] font-semibold text-ink">{t('author.servers.title')}</h2>
          <p className="text-[12px] text-muted">{t('author.servers.desc')}</p>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-5">
          {authorContent.servers.map((server, index) => (
            <ServerCard
              key={server.name}
              name={server.name}
              description={server.description}
              tint={serverTints[index % serverTints.length]}
              span={serverSpans[index % serverSpans.length]}
            />
          ))}
        </div>
      </section>

      <section className="mt-8">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className="text-[16px] font-semibold text-ink">
            {t('author.recommendations.title')}
          </h2>
          <p className="text-[12px] text-muted">{t('author.recommendations.desc')}</p>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-6">
          {authorContent.recommendations.map((recommendation, index) => {
            const Icon = recommendationIcons[index % recommendationIcons.length]
            return (
              <article
                key={recommendation.title}
                className={`bento-card ${recommendationTints[index % recommendationTints.length]} ${
                  recommendationSpans[index % recommendationSpans.length]
                } flex flex-col p-5`}
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-surface text-accent">
                  <Icon size={17} />
                </span>
                <h3 className="mt-3 text-[14px] font-semibold text-ink">{recommendation.title}</h3>
                <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">
                  {recommendation.text}
                </p>
              </article>
            )
          })}
        </div>
      </section>
    </div>
  )
}

export default AuthorView
