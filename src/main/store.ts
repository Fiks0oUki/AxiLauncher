import { app, safeStorage } from 'electron'
import { mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import type { Build, Locale } from '../shared/types'
import { isLocale } from '../shared/i18n'

export interface ElyAccount {
  username: string
  uuid: string
  accessToken: string
  clientToken: string
}

interface PersistedEly {
  username: string
  uuid: string
  clientToken: string
  accessToken: string
  encrypted: boolean
}

interface StoreData {
  gameDir: string
  builds: Build[]
  locale: Locale | null
  ely: ElyAccount | null
}

let cache: StoreData | null = null

export function dataDir(): string {
  return app.getPath('userData')
}

export function defaultGameDir(): string {
  return join(dataDir(), 'game')
}

function storePath(): string {
  return join(dataDir(), 'launcher.json')
}

function decodeAccount(raw: unknown): ElyAccount | null {
  if (!raw || typeof raw !== 'object') return null

  const data = raw as Partial<PersistedEly>
  if (
    typeof data.username !== 'string' ||
    typeof data.uuid !== 'string' ||
    typeof data.clientToken !== 'string' ||
    typeof data.accessToken !== 'string'
  ) {
    return null
  }

  let accessToken = data.accessToken
  if (data.encrypted) {
    try {
      accessToken = safeStorage.decryptString(Buffer.from(data.accessToken, 'base64'))
    } catch {
      return null
    }
  }

  return {
    username: data.username,
    uuid: data.uuid,
    clientToken: data.clientToken,
    accessToken
  }
}

function encodeAccount(account: ElyAccount | null): PersistedEly | null {
  if (!account) return null

  let accessToken = account.accessToken
  let encrypted = false

  try {
    if (safeStorage.isEncryptionAvailable()) {
      accessToken = safeStorage.encryptString(account.accessToken).toString('base64')
      encrypted = true
    }
  } catch {
    encrypted = false
    accessToken = account.accessToken
  }

  return {
    username: account.username,
    uuid: account.uuid,
    clientToken: account.clientToken,
    accessToken,
    encrypted
  }
}

export function loadStore(): StoreData {
  if (cache) return cache

  try {
    const raw = readFileSync(storePath(), 'utf8')
    const parsed = JSON.parse(raw) as Partial<{
      gameDir: string
      builds: Build[]
      locale: string
      ely: PersistedEly | null
    }>
    cache = {
      gameDir:
        typeof parsed.gameDir === 'string' && parsed.gameDir.trim()
          ? parsed.gameDir
          : defaultGameDir(),
      builds: Array.isArray(parsed.builds) ? (parsed.builds as Build[]) : [],
      locale: isLocale(parsed.locale) ? parsed.locale : null,
      ely: decodeAccount(parsed.ely)
    }
  } catch {
    cache = { gameDir: defaultGameDir(), builds: [], locale: null, ely: null }
  }

  mkdirSync(cache.gameDir, { recursive: true })
  return cache
}

export function saveStore(): void {
  if (!cache) return
  mkdirSync(dataDir(), { recursive: true })
  const payload = {
    gameDir: cache.gameDir,
    builds: cache.builds,
    locale: cache.locale,
    ely: encodeAccount(cache.ely)
  }
  writeFileSync(storePath(), JSON.stringify(payload, null, 2), 'utf8')
}

export function setLocale(locale: Locale): void {
  loadStore().locale = locale
  saveStore()
}

export function getLocale(): Locale | null {
  return loadStore().locale
}

export function findBuild(id: string): Build | undefined {
  return loadStore().builds.find((build) => build.id === id)
}

export function getElyAccount(): ElyAccount | null {
  return loadStore().ely
}

export function setElyAccount(account: ElyAccount): void {
  loadStore().ely = account
  saveStore()
}

export function clearElyAccount(): void {
  const store = loadStore()
  if (!store.ely) return
  store.ely = null
  saveStore()
}
