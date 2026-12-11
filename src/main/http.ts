import { tr } from './i18n'

export const USER_AGENT = 'AxiLauncher/1.0.0'

const REQUEST_TIMEOUT = 30_000
const MAX_RETRIES = 2
const RETRY_DELAY = 600
const BMCLAPI_BASE = 'https://bmclapi2.bangbang93.com'
const BMCLAPI_ASSETS = `${BMCLAPI_BASE}/assets`
const ASSETS_FALLBACK = 'https://bsmirror.hkmc.online/assets'
const OFFICIAL_ASSETS = 'https://resources.download.minecraft.net'

// FastMinecraftMirror использует отдельные поддомены под каждый тип файлов.
const FAST_ASSETS = 'https://resources.fastmcmirror.org'
const FAST_LIBRARIES = 'https://libraries.fastmcmirror.org'
const FAST_LAUNCHERMETA = 'https://launchermeta.fastmcmirror.org'
const FAST_LAUNCHER = 'https://launcher.fastmcmirror.org'

// Хосты Mojang, которые зеркалирует BMCLAPI.
const MIRROR_HOSTS: Record<string, string> = {
  'launchermeta.mojang.com': BMCLAPI_BASE,
  'piston-meta.mojang.com': BMCLAPI_BASE,
  'piston-data.mojang.com': BMCLAPI_BASE,
  'libraries.minecraft.net': `${BMCLAPI_BASE}/maven`,
  'libraries.mojang.com': `${BMCLAPI_BASE}/maven`
}

// Если хост Mojang уже отвалился, следующие файлы сразу берём с зеркала.
const mirrorPreferredHosts = new Set<string>()

type StatusReporter = (message: string) => void
let statusReporter: StatusReporter | null = null

export function setNetworkStatusReporter(reporter: StatusReporter | null): void {
  statusReporter = reporter
}

export function reportNetworkStatus(message: string): void {
  console.log(`[сеть] ${message}`)
  statusReporter?.(message)
}

/**
 * Извлекает путь объекта ассета (вида /ab/abcdef...) из любой поддерживаемой
 * ссылки: официальной Mojang или зеркал BMCLAPI/BSMirror.
 */
function assetPath(url: string): string | null {
  try {
    const parsed = new URL(url)
    if (parsed.hostname === 'resources.download.minecraft.net') {
      return parsed.pathname
    }
    if (parsed.pathname.startsWith('/assets/')) {
      if (
        parsed.hostname === 'bmclapi2.bangbang93.com' ||
        parsed.hostname === 'bsmirror.hkmc.online'
      ) {
        return parsed.pathname.slice('/assets'.length)
      }
    }
    return null
  } catch {
    return null
  }
}

export function isAssetUrl(url: string): boolean {
  return assetPath(url) !== null
}

/**
 * Возвращает адрес официального зеркала BMCLAPI для ссылки Mojang
 * или null, если хост не поддерживается зеркалом.
 */
export function mirrorUrl(url: string): string | null {
  try {
    const parsed = new URL(url)
    const path = assetPath(url)
    if (path) return `${BMCLAPI_ASSETS}${path}`
    const base = MIRROR_HOSTS[parsed.hostname]
    if (base) return `${base}${parsed.pathname}${parsed.search}`
    return null
  } catch {
    return null
  }
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return url
  }
}

export function isMirrorPreferred(url: string): boolean {
  try {
    return mirrorPreferredHosts.has(new URL(url).hostname)
  } catch {
    return false
  }
}

export function markMirrorPreferred(url: string): void {
  try {
    mirrorPreferredHosts.add(new URL(url).hostname)
  } catch {
    // ignore malformed URLs
  }
}

export interface NetworkTarget {
  url: string
  mirrored: boolean
}

/**
 * Возвращает адрес FastMinecraftMirror для ссылки Mojang или null,
 * если для этого типа файлов у зеркала нет поддомена.
 */
export function fastMirrorUrl(url: string): string | null {
  const path = assetPath(url)
  if (path !== null) return `${FAST_ASSETS}${path}`

  try {
    const parsed = new URL(url)
    switch (parsed.hostname) {
      case 'libraries.minecraft.net':
      case 'libraries.mojang.com':
        return `${FAST_LIBRARIES}${parsed.pathname}`
      case 'launchermeta.mojang.com':
      case 'piston-meta.mojang.com':
        return `${FAST_LAUNCHERMETA}${parsed.pathname}${parsed.search}`
      case 'launcher.mojang.com':
      case 'piston-data.mojang.com':
        return `${FAST_LAUNCHER}${parsed.pathname}${parsed.search}`
      default:
        return null
    }
  } catch {
    return null
  }
}

function dedupeTargets(targets: NetworkTarget[]): NetworkTarget[] {
  const seen = new Set<string>()
  return targets.filter((target) => {
    if (seen.has(target.url)) return false
    seen.add(target.url)
    return true
  })
}

function buildAssetTargets(path: string): NetworkTarget[] {
  // Ассеты всегда начинаем качать с зеркал, не дожидаясь сбоя Mojang.
  return dedupeTargets([
    { url: `${BMCLAPI_ASSETS}${path}`, mirrored: true },
    { url: `${ASSETS_FALLBACK}${path}`, mirrored: true },
    { url: `${FAST_ASSETS}${path}`, mirrored: true },
    { url: `${OFFICIAL_ASSETS}${path}`, mirrored: false }
  ])
}

export function buildNetworkTargets(url: string): NetworkTarget[] {
  const path = assetPath(url)
  if (path !== null) return buildAssetTargets(path)

  // Единый порядок: BMCLAPI → FastMinecraftMirror → официальный Mojang.
  const targets: NetworkTarget[] = []
  const bmclapi = mirrorUrl(url)
  if (bmclapi) targets.push({ url: bmclapi, mirrored: true })
  const fast = fastMirrorUrl(url)
  if (fast) targets.push({ url: fast, mirrored: true })
  targets.push({ url, mirrored: false })
  return dedupeTargets(targets)
}

function abortError(): Error {
  const error = new Error(tr('main.error.requestCancelled'))
  error.name = 'AbortError'
  return error
}

function requestSignal(signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT)
  return signal ? AbortSignal.any([signal, timeout]) : timeout
}

function statusCode(error: unknown): number | null {
  if (error && typeof error === 'object' && 'status' in error) {
    const value = (error as { status?: unknown }).status
    if (typeof value === 'number') return value
  }
  return null
}

export function isRetriableError(error: unknown): boolean {
  const status = statusCode(error)
  // HTTP-ответы 4xx (кроме 429) повторять бессмысленно.
  if (status !== null) return status >= 500 || status === 429
  return true
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function fetchTextOnce(url: string, signal?: AbortSignal): Promise<string> {
  const response = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: '*/*' },
    signal: requestSignal(signal)
  })
  if (!response.ok) {
    const error = new Error(
      tr('main.error.requestFailed', { status: response.status })
    ) as Error & { status: number }
    error.status = response.status
    throw error
  }
  return response.text()
}

async function fetchTextWithFallback(url: string, signal?: AbortSignal): Promise<string> {
  const preferredAtStart = isMirrorPreferred(url)
  const targets = buildNetworkTargets(url)
  let lastError: unknown = null

  for (let targetIndex = 0; targetIndex < targets.length; targetIndex += 1) {
    const { url: target, mirrored } = targets[targetIndex]

    if (mirrored) {
      console.log(`[Mirror] Использую зеркало ${hostOf(target)}: ${target}`)
    }
    if (mirrored && !preferredAtStart && targetIndex > 0) {
      reportNetworkStatus(tr('main.net.switching', { host: hostOf(target) }))
    }

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
      if (signal?.aborted) throw abortError()
      try {
        const text = await fetchTextOnce(target, signal)
        if (mirrored) {
          markMirrorPreferred(url)
          reportNetworkStatus(tr('main.net.loaded', { host: hostOf(target) }))
        }
        return text
      } catch (error) {
        if (signal?.aborted) throw abortError()
        lastError = error
        if (!isRetriableError(error)) break
        if (attempt < MAX_RETRIES) {
          reportNetworkStatus(
            tr('main.net.retry', {
              host: hostOf(target),
              attempt: attempt + 2,
              total: MAX_RETRIES + 1
            })
          )
          await sleep(RETRY_DELAY * (attempt + 1))
        }
      }
    }
  }

  if (lastError instanceof Error) throw lastError
  throw new Error(tr('main.error.downloadUrl', { url }))
}

export async function fetchText(url: string, signal?: AbortSignal): Promise<string> {
  return fetchTextWithFallback(url, signal)
}

export async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  return JSON.parse(await fetchText(url, signal)) as T
}
