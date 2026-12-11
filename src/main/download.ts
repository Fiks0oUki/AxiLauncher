import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'fs'
import { dirname, basename } from 'path'
import { Readable, Transform } from 'stream'
import { pipeline } from 'stream/promises'
import {
  buildNetworkTargets,
  hostOf,
  isAssetUrl,
  isMirrorPreferred,
  isRetriableError,
  markMirrorPreferred,
  reportNetworkStatus,
  sleep,
  USER_AGENT
} from './http'
import { tr } from './i18n'

const REQUEST_TIMEOUT = 30_000
const MAX_RETRIES = 2
const RETRY_DELAY = 600

export interface DownloadItem {
  url: string
  destination: string
  size?: number
}

export interface DownloadOptions {
  expectedSize?: number
  signal?: AbortSignal
  onProgress?: (received: number, total: number) => void
}

export interface BatchDownloadOptions {
  concurrency?: number
  signal?: AbortSignal
  onProgress?: (done: number, total: number) => void
}

function isCached(destination: string, expectedSize?: number): boolean {
  if (!existsSync(destination)) return false
  if (!expectedSize || expectedSize <= 0) return true
  try {
    return statSync(destination).size === expectedSize
  } catch {
    return false
  }
}

function abortError(): Error {
  const error = new Error(tr('main.download.cancelled'))
  error.name = 'AbortError'
  return error
}

function requestSignal(signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT)
  return signal ? AbortSignal.any([signal, timeout]) : timeout
}

let mirrorSuccessCount = 0

// Не спамим консоль на тысячах ассетов: показываем первый файл и далее каждый сотый.
function reportMirrorSuccess(fileName: string): void {
  mirrorSuccessCount += 1
  if (mirrorSuccessCount === 1 || mirrorSuccessCount % 100 === 0) {
    const suffix =
      mirrorSuccessCount > 1 ? tr('main.download.mirrorTotal', { count: mirrorSuccessCount }) : ''
    reportNetworkStatus(tr('main.download.mirrorLoaded', { file: fileName, suffix }))
  }
}

async function downloadOnce(
  url: string,
  destination: string,
  options: DownloadOptions
): Promise<void> {
  const signal = requestSignal(options.signal)
  const response = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: '*/*' },
    signal
  })

  if (!response.ok) {
    const error = new Error(
      tr('main.error.downloadFailedWithUrl', { status: response.status, url })
    ) as Error & {
      status: number
    }
    error.status = response.status
    throw error
  }

  if (!response.body) {
    throw new Error(tr('main.error.emptyResponse', { url }))
  }

  const total = Number(response.headers.get('content-length')) || options.expectedSize || 0
  const temporary = `${destination}.part`
  rmSync(temporary, { force: true })

  let received = 0
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      received += chunk.length
      options.onProgress?.(received, total)
      callback(null, chunk)
    }
  })

  try {
    const source = Readable.fromWeb(
      response.body as unknown as import('stream/web').ReadableStream<Uint8Array>
    )
    await pipeline(source, meter, createWriteStream(temporary), { signal })
    rmSync(destination, { force: true })
    renameSync(temporary, destination)
    if (total > 0) options.onProgress?.(total, total)
  } catch (error) {
    rmSync(temporary, { force: true })
    throw error
  }
}

export async function downloadFile(
  url: string,
  destination: string,
  options: DownloadOptions = {}
): Promise<void> {
  if (isCached(destination, options.expectedSize)) {
    const size = options.expectedSize ?? 0
    if (size > 0) options.onProgress?.(size, size)
    return
  }

  if (options.signal?.aborted) throw abortError()

  mkdirSync(dirname(destination), { recursive: true })

  const preferredAtStart = isMirrorPreferred(url)
  const asset = isAssetUrl(url)
  const targets = buildNetworkTargets(url)
  const fileName = basename(destination)
  let lastError: unknown = null

  for (let targetIndex = 0; targetIndex < targets.length; targetIndex += 1) {
    const { url: target, mirrored } = targets[targetIndex]

    if (asset) {
      console.log(`[Asset] Скачиваю с URL: ${target}`)
    }
    if (mirrored) {
      console.log(`[Mirror] ${fileName} <- ${hostOf(target)}`)
    }
    if (mirrored && !preferredAtStart && targetIndex > 0) {
      reportNetworkStatus(tr('main.download.switching', { host: hostOf(target), file: fileName }))
    }

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
      if (options.signal?.aborted) throw abortError()
      try {
        await downloadOnce(target, destination, options)
        if (mirrored) {
          markMirrorPreferred(url)
          reportMirrorSuccess(fileName)
        }
        return
      } catch (error) {
        if (options.signal?.aborted) throw abortError()
        lastError = error
        if (!isRetriableError(error)) break
        if (attempt < MAX_RETRIES) {
          reportNetworkStatus(
            tr('main.download.retry', {
              file: fileName,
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
  throw new Error(tr('main.error.downloadFailedUrl', { url }))
}

export async function downloadMany(
  items: DownloadItem[],
  options: BatchDownloadOptions = {}
): Promise<void> {
  if (!items.length) {
    options.onProgress?.(0, 0)
    return
  }

  const total = items.length
  const concurrency = Math.max(1, Math.min(options.concurrency ?? 8, total))
  const controller = new AbortController()
  if (options.signal?.aborted) controller.abort()
  const relayAbort = (): void => controller.abort()
  options.signal?.addEventListener('abort', relayAbort, { once: true })

  let cursor = 0
  let completed = 0
  let failure: unknown = null

  const worker = async (): Promise<void> => {
    for (;;) {
      if (controller.signal.aborted) return
      const index = cursor
      cursor += 1
      if (index >= total) return

      const item = items[index]
      try {
        await downloadFile(item.url, item.destination, {
          expectedSize: item.size,
          signal: controller.signal
        })
        completed += 1
        options.onProgress?.(completed, total)
      } catch (error) {
        if (controller.signal.aborted) return
        failure = error
        controller.abort()
        return
      }
    }
  }

  try {
    await Promise.all(Array.from({ length: concurrency }, () => worker()))
  } finally {
    options.signal?.removeEventListener('abort', relayAbort)
  }

  if (options.signal?.aborted) throw abortError()
  if (failure) throw failure
}

export function joinUrl(base: string, path: string): string {
  const root = base.endsWith('/') ? base : `${base}/`
  const tail = path.replace(/^[/\\]+/, '')
  return `${root}${tail}`
}
