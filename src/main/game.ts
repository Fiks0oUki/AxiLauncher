import { app, BrowserWindow, ipcMain } from 'electron'
import { spawnSync, type ChildProcess } from 'child_process'
import type {
  GameLogEntry,
  GameLogStream,
  GameSessionState,
  LaunchProgress,
  LaunchRequest,
  LaunchResult,
  OperationResult
} from '../shared/types'
import { getElyAccountInfo, resolveElySession } from './ely'
import { setNetworkStatusReporter } from './http'
import { tr } from './i18n'
import { launchMinecraft, ProgressTracker } from './minecraft'
import { findBuild, loadStore } from './store'

interface LaunchSession {
  buildId: string
  controller: AbortController
}

interface RunningGame {
  buildId: string
  child: ChildProcess
}

let launching: LaunchSession | null = null
let running: RunningGame | null = null
let stopRequested = false
let maintenance = false
let sessionState: GameSessionState = {
  running: false,
  buildId: null,
  pid: null,
  exitCode: null
}

function broadcast(channel: string, payload: unknown): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(channel, payload)
  }
}

function updateSession(patch: Partial<GameSessionState>): void {
  sessionState = { ...sessionState, ...patch }
  broadcast('game:state', sessionState)
}

function emitLog(buildId: string, stream: GameLogStream, line: string): void {
  if (!buildId) return
  const trimmed = line.replace(/\r$/, '').slice(0, 4000)
  if (!trimmed.trim()) return
  const entry: GameLogEntry = { buildId, stream, line: trimmed, at: Date.now() }
  broadcast('game:log', entry)
}

function emitProgress(progress: LaunchProgress): void {
  broadcast('game:progress', progress)
}

function pumpLines(stream: NodeJS.ReadableStream | null, onLine: (line: string) => void): void {
  if (!stream) return
  let buffer = ''
  stream.setEncoding('utf8')
  stream.on('data', (chunk: string) => {
    buffer += chunk
    const lines = buffer.split(/\r?\n/)
    buffer = lines.pop() ?? ''
    for (const line of lines) onLine(line)
  })
  stream.on('end', () => {
    if (buffer.trim()) onLine(buffer)
    buffer = ''
  })
}

function normalizeNickname(value: string): string {
  return (value ?? '')
    .trim()
    .replace(/[^A-Za-z0-9_]/g, '')
    .slice(0, 16)
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

function killChild(child: ChildProcess): void {
  if (!child.pid || child.killed) return
  if (process.platform === 'win32') {
    try {
      spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true })
    } catch {
      // Fall back to the plain kill call below.
    }
  }
  try {
    child.kill()
  } catch {
    // The process may have already exited.
  }
}

// Сворачиваем лаунчер, пока игра запущена, чтобы не занимать экран и ресурсы,
// и показываем его снова, когда игра закрывается.
function setLauncherVisible(visible: boolean): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (window.isDestroyed()) continue
    if (visible) {
      if (window.isMinimized()) window.restore()
      window.show()
    } else {
      window.minimize()
    }
  }
}

function attachGame(buildId: string, child: ChildProcess): void {
  running = { buildId, child }
  updateSession({ running: true, buildId, pid: child.pid ?? null, exitCode: null })
  setLauncherVisible(false)
  emitLog(buildId, 'system', tr('main.game.launched'))

  pumpLines(child.stdout as NodeJS.ReadableStream | null, (line) =>
    emitLog(buildId, 'stdout', line)
  )
  pumpLines(child.stderr as NodeJS.ReadableStream | null, (line) =>
    emitLog(buildId, 'stderr', line)
  )

  let settled = false
  const finish = (exitCode: number | null, reason?: string): void => {
    if (settled) return
    settled = true
    setLauncherVisible(true)
    const stopped = stopRequested
    stopRequested = false
    if (running?.child === child) running = null
    updateSession({ running: false, pid: null, exitCode: stopped ? null : exitCode })
    if (stopped) {
      emitLog(buildId, 'system', tr('main.game.stopped'))
      return
    }
    if (reason) emitLog(buildId, 'system', reason)
    if (exitCode !== null) {
      emitLog(buildId, 'system', tr('main.game.exitedCode', { code: exitCode }))
    }
  }

  child.on('error', (error) =>
    finish(null, tr('main.game.processError', { error: errorMessage(error) }))
  )
  child.on('close', (code) => finish(code))
}

async function handleLaunch(request: LaunchRequest): Promise<LaunchResult> {
  const buildId = request?.buildId
  if (!buildId) return { ok: false, message: tr('main.game.noBuild') }
  if (maintenance) return { ok: false, message: tr('main.game.maintenance'), buildId }
  if (launching || running) {
    return { ok: false, message: tr('main.game.alreadyRunning'), buildId }
  }

  const build = findBuild(buildId)
  if (!build) return { ok: false, message: tr('main.error.buildNotFound'), buildId }

  const offlineNickname = normalizeNickname(request.nickname)
  const hasElyAccount = getElyAccountInfo() !== null
  if (!hasElyAccount && !offlineNickname) {
    console.error(
      '[game-launch] Rejected: no account selected (Ely.by token missing and offline nickname is empty).'
    )
    throw new Error(tr('main.game.accountRequired'))
  }

  const controller = new AbortController()
  const session: LaunchSession = { buildId, controller }
  launching = session
  stopRequested = false

  updateSession({ running: true, buildId, pid: null, exitCode: null })
  emitLog(
    buildId,
    'system',
    tr('main.game.preparing', { name: build.name, version: build.version })
  )

  const tracker = new ProgressTracker((update) => emitProgress({ buildId, ...update }))
  const memoryMb = Math.max(1024, Math.min(16384, Math.round(request.memoryMb || 4096)))

  setNetworkStatusReporter((message) => emitLog(buildId, 'system', message))

  try {
    const elySession = await resolveElySession()
    if (elySession.status === 'expired') {
      throw new Error(tr('main.game.elyExpired'))
    }

    if (elySession.status === 'ok') {
      emitLog(buildId, 'system', tr('main.game.elyAccount', { name: elySession.account.username }))
    }

    const result = await launchMinecraft({
      build,
      gameDir: loadStore().gameDir,
      nickname: elySession.status === 'ok' ? elySession.account.username : offlineNickname,
      memoryMb,
      launcherVersion: app.getVersion(),
      signal: controller.signal,
      tracker,
      onLog: (stream, line) => emitLog(buildId, stream, line),
      ely: elySession.status === 'ok' ? elySession.account : null,
      aikarFlags: request.aikarFlags !== false
    })

    if (controller.signal.aborted) {
      killChild(result.child)
      throw Object.assign(new Error(tr('main.game.launchCancelled')), { name: 'AbortError' })
    }

    launching = null
    attachGame(buildId, result.child)
    return { ok: true, buildId }
  } catch (error) {
    if (launching === session) launching = null
    if (controller.signal.aborted) {
      updateSession({ running: false, pid: null, exitCode: null })
      emitLog(buildId, 'system', tr('main.game.launchCancelled'))
      return { ok: false, message: tr('main.game.launchCancelled'), buildId }
    }

    updateSession({ running: false, pid: null, exitCode: null })
    emitLog(buildId, 'stderr', errorMessage(error))
    return { ok: false, message: errorMessage(error), buildId }
  } finally {
    setNetworkStatusReporter(null)
  }
}

function handleStop(): OperationResult {
  const session = launching
  const game = running
  if (!session && !game) return { ok: false, message: tr('main.game.notRunning') }

  const buildId = session?.buildId ?? game?.buildId ?? null
  if (buildId) emitLog(buildId, 'system', tr('main.game.stopping'))
  stopRequested = true
  session?.controller.abort()
  if (game) killChild(game.child)
  return { ok: true }
}

export function registerGameIpc(): void {
  ipcMain.handle('game:get-state', () => sessionState)
  ipcMain.handle('game:launch', (_event, request: LaunchRequest) => handleLaunch(request))
  ipcMain.handle('game:stop', () => handleStop())
}

export function isGameBusy(): boolean {
  return launching !== null || running !== null
}

export function setMaintenanceActive(value: boolean): void {
  maintenance = value
}

export function killActiveGameSync(): void {
  launching?.controller.abort()
  launching = null
  if (running) {
    killChild(running.child)
    running = null
  }
  sessionState = { running: false, buildId: null, pid: null, exitCode: null }
}
