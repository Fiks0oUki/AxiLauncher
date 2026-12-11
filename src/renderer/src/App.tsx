import { useCallback, useEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import Titlebar from './components/Titlebar'
import Sidebar from './components/Sidebar'
import ElyLoginModal from './components/ElyLoginModal'
import AccountRequiredModal from './components/AccountRequiredModal'
import AxiChat from './components/AxiChat'
import ImportBuildModal from './components/ImportBuildModal'
import { diagnose } from './lib/diagnosis'
import type { CrashDiagnosis } from './lib/diagnosis'
import { playBubbleSound } from './lib/sound'
import { setTheme } from './lib/theme'
import BuildsView from './views/BuildsView'
import ModrinthView from './views/ModrinthView'
import AuthorView from './views/AuthorView'
import SettingsView from './views/SettingsView'
import { useI18n } from './i18n'
import type {
  Build,
  CreateBuildInput,
  ElyAccountInfo,
  GameLogEntry,
  GameSessionState,
  LauncherState,
  LaunchProgress,
  RepairState,
  Tab
} from './types'

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

function App(): React.JSX.Element {
  const { t } = useI18n()
  const [tab, setTab] = useState<Tab>('builds')
  const [nickname, setNickname] = useState(() => localStorage.getItem('axi-nickname') ?? '')
  const [elyAccount, setElyAccount] = useState<ElyAccountInfo | null>(null)
  const [elyModalOpen, setElyModalOpen] = useState(false)
  const [accountPromptOpen, setAccountPromptOpen] = useState(false)
  const [state, setState] = useState<LauncherState | null>(null)
  const [selectedBuildId, setSelectedBuildId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [session, setSession] = useState<GameSessionState>({
    running: false,
    buildId: null,
    pid: null,
    exitCode: null
  })
  const [progress, setProgress] = useState<LaunchProgress | null>(null)
  const [logs, setLogs] = useState<GameLogEntry[]>([])
  const [consoleOpen, setConsoleOpen] = useState(false)
  const [repair, setRepair] = useState<RepairState>({
    buildId: null,
    active: false,
    percent: 0,
    detail: null
  })
  const [axiChat, setAxiChat] = useState<{
    diagnosis: CrashDiagnosis | null
    buildId: string | null
    openedAt: number
  } | null>(null)
  const [importPath, setImportPath] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const dragDepthRef = useRef(0)
  const logsRef = useRef<GameLogEntry[]>([])
  const previousSessionRef = useRef<GameSessionState | null>(null)
  const axiClicksRef = useRef(0)
  const axiClickTimerRef = useRef<number | null>(null)

  const openAxiChat = useCallback(
    (diagnosis: CrashDiagnosis | null, buildId: string | null): void => {
      setAxiChat({ diagnosis, buildId, openedAt: Date.now() })
    },
    []
  )

  const handleAxiClick = useCallback((): void => {
    axiClicksRef.current += 1
    playBubbleSound(axiClicksRef.current)

    if (axiClickTimerRef.current) window.clearTimeout(axiClickTimerRef.current)

    if (axiClicksRef.current >= 5) {
      axiClicksRef.current = 0
      axiClickTimerRef.current = null
      setTheme('secret')
      return
    }

    axiClickTimerRef.current = window.setTimeout(() => {
      axiClicksRef.current = 0
      axiClickTimerRef.current = null
    }, 1600)
  }, [])

  useEffect(() => {
    return () => {
      if (axiClickTimerRef.current) window.clearTimeout(axiClickTimerRef.current)
    }
  }, [])

  useEffect(() => {
    logsRef.current = logs
  }, [logs])

  useEffect(() => {
    localStorage.setItem('axi-nickname', nickname)
  }, [nickname])

  useEffect(() => {
    const api = window.api
    if (!api) return
    let active = true

    api.ely
      .getAccount()
      .then((account) => {
        if (active) setElyAccount(account)
      })
      .catch(() => undefined)

    api.ely
      .restore()
      .then((account) => {
        if (!active) return
        setElyAccount(account)
      })
      .catch(() => undefined)

    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    const api = window.api
    if (!api) return
    let active = true
    const offProgress = api.game.onProgress((next) => setProgress(next))
    const offLog = api.game.onLog((entry) => {
      setLogs((previous) => {
        const next = [...previous, entry]
        return next.length > 1500 ? next.slice(next.length - 1500) : next
      })
    })
    const offState = api.game.onState((next) => {
      const previous = previousSessionRef.current
      previousSessionRef.current = next
      setSession(next)

      if (previous?.running && !next.running && next.exitCode !== null && next.exitCode !== 0) {
        const buildId = next.buildId ?? previous.buildId
        window.setTimeout(() => {
          const buildLogs = buildId
            ? logsRef.current.filter((entry) => entry.buildId === buildId)
            : logsRef.current
          openAxiChat(
            diagnose(
              buildLogs.length > 0 ? buildLogs : logsRef.current,
              next.exitCode,
              null,
              'crash'
            ),
            buildId
          )
        }, 350)
      }
    })
    const offRepairProgress = api.repair.onProgress((next) =>
      setRepair((current) => ({
        buildId: next.buildId,
        active: current.buildId === next.buildId ? current.active : true,
        percent: next.percent,
        detail: next.detail
      }))
    )
    const offRepairLog = api.repair.onLog((entry) =>
      setLogs((previous) => {
        const next = [...previous, entry]
        return next.length > 1500 ? next.slice(next.length - 1500) : next
      })
    )

    api.game
      .getState()
      .then((next) => {
        if (!active) return
        previousSessionRef.current = next
        setSession(next)
      })
      .catch(() => undefined)

    return () => {
      active = false
      offProgress()
      offLog()
      offState()
      offRepairProgress()
      offRepairLog()
    }
  }, [openAxiChat])

  const refresh = useCallback(async (): Promise<void> => {
    const next = await window.api.launcher.getState()
    setState(next)
    setSelectedBuildId((current) =>
      current && next.builds.some((build) => build.id === current)
        ? current
        : (next.builds[0]?.id ?? null)
    )
  }, [])

  useEffect(() => {
    let cancelled = false
    const timer = setTimeout(() => {
      refresh().catch((error) => {
        if (!cancelled) setNotice(errorMessage(error))
      })
    }, 0)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [refresh])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), 5000)
    return () => clearTimeout(timer)
  }, [notice])

  const selectedBuild = state?.builds.find((build) => build.id === selectedBuildId) ?? null
  const axiChatBuild = axiChat?.buildId
    ? (state?.builds.find((build) => build.id === axiChat.buildId) ?? null)
    : null

  const handleCreate = async (input: CreateBuildInput): Promise<Build> => {
    const build = await window.api.launcher.createBuild(input)
    await refresh()
    setSelectedBuildId(build.id)
    return build
  }

  const handleImportDialog = useCallback(async (): Promise<void> => {
    try {
      const path = await window.api.launcher.chooseImportFile()
      if (path) setImportPath(path)
    } catch (error) {
      setNotice(errorMessage(error))
    }
  }, [])

  const handleImported = useCallback(
    async (build: Build): Promise<void> => {
      setTab('builds')
      await refresh()
      setSelectedBuildId(build.id)
    },
    [refresh]
  )

  const handleDragEnter = (event: React.DragEvent<HTMLDivElement>): void => {
    if (!event.dataTransfer?.types?.includes('Files')) return
    event.preventDefault()
    dragDepthRef.current += 1
    setDragging(true)
  }

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>): void => {
    if (!event.dataTransfer?.types?.includes('Files')) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }

  const handleDragLeave = (event: React.DragEvent<HTMLDivElement>): void => {
    event.preventDefault()
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
    if (dragDepthRef.current === 0) setDragging(false)
  }

  const handleDrop = (event: React.DragEvent<HTMLDivElement>): void => {
    event.preventDefault()
    dragDepthRef.current = 0
    setDragging(false)

    const file = event.dataTransfer?.files?.[0]
    if (!file) return

    const lower = file.name.toLowerCase()
    if (!lower.endsWith('.mrpack') && !lower.endsWith('.zip')) {
      setNotice(t('import.invalidType'))
      return
    }

    const path = window.api.files.getPathForFile(file)
    if (!path) {
      setNotice(t('import.invalidType'))
      return
    }

    setImportPath(path)
  }

  const handleDelete = async (id: string): Promise<void> => {
    await window.api.launcher.deleteBuild(id)
    await refresh()
  }

  const handleOpenFolder = async (id: string): Promise<void> => {
    try {
      await window.api.launcher.openInstance(id)
    } catch (error) {
      setNotice(errorMessage(error))
    }
  }

  const handleLaunch = async (build: Build): Promise<void> => {
    if (session.running) {
      setNotice(t('notice.gameRunning'))
      return
    }

    const offlineNickname = nickname.trim().replace(/[^A-Za-z0-9_]/g, '')
    if (!elyAccount && !offlineNickname) {
      setAccountPromptOpen(true)
      return
    }

    const stored = Number(localStorage.getItem('axi-memory'))
    const memoryGb = stored >= 2 && stored <= 16 ? stored : 8
    const aikarFlags = localStorage.getItem('axi-aikar-flags') !== 'false'

    setLogs([])
    setProgress(null)
    setConsoleOpen(true)

    try {
      const result = await window.api.game.launch({
        buildId: build.id,
        nickname: offlineNickname,
        memoryMb: memoryGb * 1024,
        aikarFlags
      })
      if (!result.ok) {
        const message = result.message ?? t('notice.launchFailed')
        setNotice(message)
        if (message !== t('main.game.launchCancelled')) {
          openAxiChat(diagnose(logsRef.current, null, message, 'error'), build.id)
        }
      }
    } catch (error) {
      const message = errorMessage(error)
      setNotice(message)
      openAxiChat(diagnose(logsRef.current, null, message, 'error'), build.id)
    }
  }

  const handleStop = async (): Promise<void> => {
    try {
      const result = await window.api.game.stop()
      if (!result.ok && result.message) setNotice(result.message)
    } catch (error) {
      setNotice(errorMessage(error))
    }
  }

  const handleElySuccess = (account: ElyAccountInfo): void => {
    setElyAccount(account)
    setElyModalOpen(false)
    setNotice(t('notice.loginSuccess', { name: account.username }))
  }

  const handleElyOffline = async (name: string): Promise<void> => {
    const clean = name
      .trim()
      .replace(/[^A-Za-z0-9_]/g, '')
      .slice(0, 16)

    if (elyAccount) {
      try {
        await window.api.ely.logout()
      } catch {
        // Переключаемся в оффлайн даже при ошибке сети.
      }
    }

    setElyAccount(null)
    setNickname(clean || 'Player')
    setElyModalOpen(false)
    setNotice(t('notice.offlineMode', { name: clean || 'Player' }))
  }

  const handleAccountLogout = async (): Promise<void> => {
    if (elyAccount) {
      try {
        const result = await window.api.ely.logout()
        if (!result.ok) {
          setNotice(result.message ?? t('notice.logoutFailed'))
          return
        }
      } catch (error) {
        setNotice(errorMessage(error))
        return
      }
    }

    setElyAccount(null)
    setNickname('')
    setElyModalOpen(false)
    setNotice(t('notice.loggedOut'))
  }

  const handleRepair = async (build: Build): Promise<void> => {
    setLogs([])
    setConsoleOpen(true)
    setRepair({
      buildId: build.id,
      active: true,
      percent: 0,
      detail: t('notice.repairPreparing')
    })
    try {
      const result = await window.api.repair.start(build.id)
      if (result.ok) {
        setNotice(t('notice.repairSuccess'))
      } else {
        const message = result.message ?? t('notice.repairFailed')
        setNotice(message)
        if (message !== t('main.repair.cancelled')) {
          openAxiChat(diagnose(logsRef.current, null, message, 'error'), build.id)
        }
      }
    } catch (error) {
      const message = errorMessage(error)
      setNotice(message)
      openAxiChat(diagnose(logsRef.current, null, message, 'error'), build.id)
    } finally {
      setRepair((current) =>
        current.buildId === build.id ? { ...current, active: false, detail: null } : current
      )
    }
  }

  return (
    <div
      className="relative flex h-full w-full flex-col text-ink"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div className="app-atmosphere" aria-hidden="true" />
      <div className="relative z-10 flex min-h-0 flex-1 flex-col">
        <Titlebar onAxiClick={handleAxiClick} />
        <div className="flex min-h-0 flex-1">
          <Sidebar
            tab={tab}
            onTabChange={setTab}
            elyAccount={elyAccount}
            nickname={nickname}
            onAccountClick={() => setElyModalOpen(true)}
            onOpenChat={() => openAxiChat(null, null)}
            onAxiClick={handleAxiClick}
          />
          <main className="scroll-slim relative min-w-0 flex-1 overflow-y-auto p-8">
            <div className="mx-auto w-full max-w-5xl">
              {tab === 'builds' && (
                <BuildsView
                  builds={state?.builds ?? []}
                  selectedId={selectedBuildId}
                  loaded={state !== null}
                  session={session}
                  progress={progress}
                  logs={logs}
                  consoleOpen={consoleOpen}
                  repair={repair}
                  onConsoleOpenChange={setConsoleOpen}
                  onSelect={setSelectedBuildId}
                  onCreate={handleCreate}
                  onImport={() => void handleImportDialog()}
                  onDelete={handleDelete}
                  onOpenFolder={handleOpenFolder}
                  onLaunch={handleLaunch}
                  onStop={handleStop}
                  onRepair={handleRepair}
                  onNotice={setNotice}
                />
              )}
              {tab === 'modrinth' && (
                <ModrinthView
                  builds={state?.builds ?? []}
                  build={selectedBuild}
                  onSelectBuild={setSelectedBuildId}
                  onGoToBuilds={() => setTab('builds')}
                  onBuildsChanged={refresh}
                  onNotice={setNotice}
                />
              )}
              {tab === 'author' && <AuthorView />}
              {tab === 'settings' && (
                <SettingsView
                  gameDir={state?.gameDir ?? ''}
                  onGameDirChanged={refresh}
                  onNotice={setNotice}
                />
              )}
            </div>
          </main>
        </div>
      </div>

      {elyModalOpen && (
        <ElyLoginModal
          onClose={() => setElyModalOpen(false)}
          onSuccess={handleElySuccess}
          onOffline={handleElyOffline}
          offlineNickname={nickname}
          elyAccount={elyAccount}
          onLogout={handleAccountLogout}
        />
      )}

      {accountPromptOpen && (
        <AccountRequiredModal
          onClose={() => setAccountPromptOpen(false)}
          onOpenAccount={() => {
            setAccountPromptOpen(false)
            setElyModalOpen(true)
          }}
        />
      )}

      {dragging && (
        <div className="manage-overlay animate-fade pointer-events-none fixed inset-0 z-40 flex items-center justify-center p-6">
          <div className="manage-shell flex flex-col items-center rounded-3xl border-2 border-dashed border-line-strong px-10 py-12 text-center shadow-[var(--shadow-pop)]">
            <span className="tint-mint grid h-16 w-16 place-items-center rounded-2xl border border-line bg-surface text-accent">
              <Download size={30} />
            </span>
            <p className="mt-4 text-[17px] font-semibold text-ink">{t('import.dropTitle')}</p>
            <p className="mt-1 text-[12.5px] text-muted">{t('import.dropHint')}</p>
          </div>
        </div>
      )}

      {importPath && (
        <ImportBuildModal
          key={importPath}
          archivePath={importPath}
          onClose={() => setImportPath(null)}
          onImported={(build) => void handleImported(build)}
          onNotice={setNotice}
        />
      )}

      {notice && (
        <div className="panel-pop animate-fade pointer-events-none fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-xl border border-line px-4 py-2.5 text-[12.5px] text-ink">
          {notice}
        </div>
      )}

      {axiChat && (
        <AxiChat
          key={axiChat.openedAt}
          diagnosis={axiChat.diagnosis}
          buildId={axiChat.buildId}
          buildName={axiChatBuild?.name ?? null}
          onClose={() => setAxiChat(null)}
          onOpenConsole={() => {
            setTab('builds')
            setConsoleOpen(true)
          }}
          onOpenFolder={() => {
            if (axiChat.buildId) void handleOpenFolder(axiChat.buildId)
          }}
        />
      )}
    </div>
  )
}

export default App
