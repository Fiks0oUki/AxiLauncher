import { BrowserWindow, ipcMain } from 'electron'
import type {
  GameLogEntry,
  GameLogStream,
  LaunchProgress,
  RepairRequest,
  RepairResult
} from '../shared/types'
import { isGameBusy, setMaintenanceActive } from './game'
import { setNetworkStatusReporter } from './http'
import { tr } from './i18n'
import { ProgressTracker, repairMinecraft } from './minecraft'
import { findBuild, loadStore } from './store'

let repairing = false

function broadcast(channel: string, payload: unknown): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(channel, payload)
  }
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

async function handleRepair(request: RepairRequest): Promise<RepairResult> {
  const buildId = request?.buildId
  if (!buildId) return { ok: false, message: tr('main.game.noBuild') }
  if (repairing) return { ok: false, message: tr('main.repair.alreadyRunning'), buildId }
  if (isGameBusy()) {
    return { ok: false, message: tr('main.repair.gameRunning'), buildId }
  }

  const build = findBuild(buildId)
  if (!build) return { ok: false, message: tr('main.error.buildNotFound'), buildId }

  repairing = true
  setMaintenanceActive(true)
  const controller = new AbortController()

  const emitLog = (stream: GameLogStream, line: string): void => {
    const trimmed = line.replace(/\r$/, '').slice(0, 4000)
    if (!trimmed.trim()) return
    const entry: GameLogEntry = { buildId, stream, line: trimmed, at: Date.now() }
    broadcast('repair:log', entry)
  }

  const tracker = new ProgressTracker((update) =>
    broadcast('repair:progress', { buildId, ...update } satisfies LaunchProgress)
  )

  setNetworkStatusReporter((message) => emitLog('system', message))

  try {
    await repairMinecraft({
      build,
      gameDir: loadStore().gameDir,
      signal: controller.signal,
      tracker,
      onLog: emitLog
    })
    emitLog('system', tr('notice.repairSuccess'))
    return { ok: true, buildId }
  } catch (error) {
    if (controller.signal.aborted) {
      emitLog('system', tr('main.repair.cancelled'))
      return { ok: false, message: tr('main.repair.cancelled'), buildId }
    }
    const message = errorMessage(error)
    emitLog('stderr', message)
    return { ok: false, message, buildId }
  } finally {
    setNetworkStatusReporter(null)
    setMaintenanceActive(false)
    repairing = false
  }
}

export function registerRepairIpc(): void {
  ipcMain.handle('repair:build', (_event, request: RepairRequest) => handleRepair(request))
}
