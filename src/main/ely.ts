import { randomUUID } from 'crypto'
import { existsSync, mkdirSync, statSync } from 'fs'
import { dirname, join } from 'path'
import type {
  ElyAccountInfo,
  ElyLoginRequest,
  ElyLoginResponse,
  GameLogStream,
  LaunchStage,
  OperationResult
} from '../shared/types'
import { downloadFile } from './download'
import { fetchJson, USER_AGENT } from './http'
import { tr } from './i18n'
import { clearElyAccount, dataDir, getElyAccount, setElyAccount, type ElyAccount } from './store'

const AUTH_BASE = 'https://authserver.ely.by'
const SKINS_BASE = 'https://skinsystem.ely.by'
const AUTHLIB_RELEASE_URL =
  'https://api.github.com/repos/yushijinhun/authlib-injector/releases/latest'

export const AUTHLIB_INJECTOR_AGENT = 'ely.by'

interface AuthResponse {
  accessToken: string
  clientToken: string
  selectedProfile?: { id: string; name: string }
  availableProfiles?: Array<{ id: string; name: string }>
  user?: { id: string; username: string }
}

interface GithubAsset {
  name: string
  browser_download_url: string
}

interface GithubRelease {
  tag_name: string
  assets: GithubAsset[]
}

interface StatusTracker {
  report: (
    stage: LaunchStage,
    ratio: number,
    detail?: string | null,
    indeterminate?: boolean
  ) => void
}

type AuthResult<T> =
  | { ok: true; data: T }
  | {
      ok: false
      network: boolean
      status: number | null
      error: string
      errorMessage: string
    }

function accountInfo(account: ElyAccount): ElyAccountInfo {
  return {
    username: account.username,
    uuid: account.uuid,
    avatarUrl: `${SKINS_BASE}/skins/${encodeURIComponent(account.username)}.png`
  }
}

async function postAuth<T>(path: string, body: unknown): Promise<AuthResult<T>> {
  let response: Response
  try {
    response = await fetch(`${AUTH_BASE}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': USER_AGENT
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000)
    })
  } catch {
    return {
      ok: false,
      network: true,
      status: null,
      error: 'NetworkError',
      errorMessage: ''
    }
  }

  const text = await response.text()
  let data: unknown = null
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = null
    }
  }

  if (!response.ok) {
    const payload = (data ?? {}) as { error?: string; errorMessage?: string }
    return {
      ok: false,
      network: false,
      status: response.status,
      error: payload.error ?? '',
      errorMessage: payload.errorMessage ?? ''
    }
  }

  return { ok: true, data: data as T }
}

function isTwoFactorRequired(errorMessage: string): boolean {
  const message = errorMessage.toLowerCase()
  return message.includes('two factor') || message.includes('two-factor')
}

function friendlyError(status: number | null, error: string, errorMessage: string): string {
  if (isTwoFactorRequired(errorMessage)) {
    return tr('main.ely.codeRequired')
  }
  if (error === 'ForbiddenOperationException') {
    if (
      errorMessage.toLowerCase().includes('invalid credentials') ||
      errorMessage.toLowerCase().includes('invalid email or password')
    ) {
      return tr('main.ely.badCredentials')
    }
    return tr('main.ely.rejected')
  }
  if (status === 404) return tr('main.ely.notFound')
  if (status !== null && status >= 500) return tr('main.ely.serverUnavailable')
  if (errorMessage) return errorMessage
  if (status !== null) return tr('main.ely.authError', { status })
  return tr('main.ely.unreachable')
}

function pickProfile(data: AuthResponse): { id: string; name: string } | null {
  return data.selectedProfile ?? data.availableProfiles?.[0] ?? null
}

async function validateToken(accessToken: string): Promise<boolean | null> {
  const result = await postAuth<unknown>('/auth/validate', { accessToken })
  if (result.ok) return true
  if (result.network) return null
  return false
}

async function refreshAccount(account: ElyAccount): Promise<ElyAccount | null> {
  const result = await postAuth<AuthResponse>('/auth/refresh', {
    accessToken: account.accessToken,
    clientToken: account.clientToken,
    requestUser: true
  })

  if (!result.ok) {
    if (!result.network) clearElyAccount()
    return null
  }

  const profile = pickProfile(result.data)
  const next: ElyAccount = {
    username: profile?.name ?? account.username,
    uuid: profile?.id ?? account.uuid,
    accessToken: result.data.accessToken,
    clientToken: result.data.clientToken || account.clientToken
  }
  setElyAccount(next)
  return next
}

export function getElyAccountInfo(): ElyAccountInfo | null {
  const account = getElyAccount()
  return account ? accountInfo(account) : null
}

export async function loginEly(request: ElyLoginRequest): Promise<ElyLoginResponse> {
  const username = (request.username ?? '').trim()
  const password = request.password ?? ''

  if (!username || !password) {
    return { ok: false, message: tr('main.ely.credentialsRequired') }
  }

  const existing = getElyAccount()
  const clientToken = existing?.clientToken || randomUUID()
  const code = (request.code ?? '').trim()
  const secret = code ? `${password}:${code}` : password

  const result = await postAuth<AuthResponse>('/auth/authenticate', {
    username,
    password: secret,
    clientToken,
    requestUser: true
  })

  if (!result.ok) {
    if (isTwoFactorRequired(result.errorMessage)) {
      return {
        ok: false,
        requiresTwoFactor: true,
        message: tr('main.ely.2faRequired')
      }
    }
    if (code && result.error === 'ForbiddenOperationException') {
      return { ok: false, message: tr('main.ely.2faInvalid') }
    }
    return {
      ok: false,
      message: friendlyError(result.status, result.error, result.errorMessage)
    }
  }

  const profile = pickProfile(result.data)
  if (!profile) {
    return { ok: false, message: tr('main.ely.noMinecraftProfile') }
  }

  const account: ElyAccount = {
    username: profile.name,
    uuid: profile.id,
    accessToken: result.data.accessToken,
    clientToken: result.data.clientToken || clientToken
  }
  setElyAccount(account)

  return { ok: true, account: accountInfo(account) }
}

export type ElySession =
  { status: 'none' } | { status: 'ok'; account: ElyAccount } | { status: 'expired' }

export async function resolveElySession(): Promise<ElySession> {
  const account = getElyAccount()
  if (!account) return { status: 'none' }

  const valid = await validateToken(account.accessToken)
  if (valid === true) return { status: 'ok', account }
  if (valid === null) return { status: 'ok', account }

  const refreshed = await refreshAccount(account)
  if (!refreshed) return { status: 'expired' }
  return { status: 'ok', account: refreshed }
}

export async function restoreElySession(): Promise<ElyAccountInfo | null> {
  const session = await resolveElySession()
  if (session.status === 'ok') return accountInfo(session.account)
  return null
}

export async function logoutEly(): Promise<OperationResult> {
  const account = getElyAccount()
  if (account) {
    clearElyAccount()
    void postAuth<unknown>('/auth/invalidate', {
      accessToken: account.accessToken,
      clientToken: account.clientToken
    })
  }
  return { ok: true }
}

export function authlibInjectorPath(): string {
  return join(dataDir(), 'libraries', 'authlib-injector.jar')
}

export async function ensureAuthlibInjector(
  tracker: StatusTracker,
  signal: AbortSignal,
  onLog: (stream: GameLogStream, line: string) => void
): Promise<string> {
  const destination = authlibInjectorPath()

  if (existsSync(destination)) {
    try {
      if (statSync(destination).size > 0) {
        onLog('system', tr('main.ely.authlibFound'))
        return destination
      }
    } catch {
      // Повреждённый файл будет скачан заново.
    }
  }

  onLog('system', tr('main.ely.authlibDownloading'))
  tracker.report('launch', 0.02, tr('main.ely.authlibDownloadingLabel'), true)

  const release = await fetchJson<GithubRelease>(AUTHLIB_RELEASE_URL, signal)
  const asset = release.assets.find(
    (item) => /\.jar$/i.test(item.name) && !/sources|javadoc/i.test(item.name)
  )

  if (!asset) {
    throw new Error(tr('main.ely.authlibNotFound'))
  }

  mkdirSync(dirname(destination), { recursive: true })
  await downloadFile(asset.browser_download_url, destination, {
    signal,
    onProgress: (received, total) => {
      if (total > 0) {
        const ratio = Math.min(1, received / total)
        tracker.report(
          'launch',
          0.02 + ratio * 0.1,
          `authlib-injector ${Math.round(ratio * 100)}%`,
          false
        )
      }
    }
  })

  onLog('system', tr('main.ely.authlibReady', { name: asset.name }))
  return destination
}
