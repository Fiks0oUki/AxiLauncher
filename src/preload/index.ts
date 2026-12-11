import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { IpcRendererEvent } from 'electron'
import type {
  ApplyContentUpdateRequest,
  Build,
  ContentFile,
  ContentToggleRequest,
  ContentUpdateRequest,
  ContentUpdateResult,
  CreateBuildInput,
  DeleteContentRequest,
  DownloadRequest,
  ElyAccountInfo,
  ElyLoginRequest,
  ElyLoginResponse,
  GameLogEntry,
  GameSessionState,
  ImportBuildRequest,
  ImportBuildResult,
  ImportInspection,
  ImportProgress,
  InstalledEntry,
  LauncherState,
  LaunchProgress,
  LaunchRequest,
  LaunchResult,
  LoaderVersion,
  Locale,
  MinecraftVersion,
  ModpackInstallRequest,
  ModpackInstallResult,
  ModrinthHit,
  ModrinthSearchParams,
  ModLoader,
  OperationResult,
  ProjectInfo,
  RepairResult,
  ResolvedFile,
  VersionFileQuery
} from '../shared/types'

function subscribe<T>(channel: string, listener: (payload: T) => void): () => void {
  const handler = (_event: IpcRendererEvent, payload: T): void => listener(payload)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

// Custom APIs for renderer
const api = {
  windowControls: {
    minimize: (): void => ipcRenderer.send('window:minimize'),
    toggleMaximize: (): void => ipcRenderer.send('window:toggle-maximize'),
    close: (): void => ipcRenderer.send('window:close')
  },
  launcher: {
    getState: (): Promise<LauncherState> => ipcRenderer.invoke('launcher:get-state'),
    setLocale: (locale: Locale): Promise<OperationResult> =>
      ipcRenderer.invoke('launcher:set-locale', locale),
    chooseGameDir: (): Promise<string | null> => ipcRenderer.invoke('launcher:choose-game-dir'),
    createBuild: (input: CreateBuildInput): Promise<Build> =>
      ipcRenderer.invoke('launcher:create-build', input),
    deleteBuild: (id: string): Promise<OperationResult> =>
      ipcRenderer.invoke('launcher:delete-build', id),
    openInstance: (id: string): Promise<OperationResult> =>
      ipcRenderer.invoke('launcher:open-instance', id),
    openGameDir: (): Promise<OperationResult> => ipcRenderer.invoke('launcher:open-game-dir'),
    getInstalled: (buildId: string): Promise<InstalledEntry[]> =>
      ipcRenderer.invoke('launcher:get-installed', buildId),
    chooseImportFile: (): Promise<string | null> =>
      ipcRenderer.invoke('launcher:choose-import-file'),
    inspectImport: (archivePath: string): Promise<ImportInspection> =>
      ipcRenderer.invoke('launcher:inspect-import', archivePath),
    isBuildNameTaken: (name: string): Promise<boolean> =>
      ipcRenderer.invoke('launcher:build-name-taken', name),
    importBuild: (request: ImportBuildRequest): Promise<ImportBuildResult> =>
      ipcRenderer.invoke('launcher:import-build', request),
    onImportProgress: (listener: (progress: ImportProgress) => void): (() => void) =>
      subscribe('launcher:import-progress', listener)
  },
  files: {
    getPathForFile: (file: Parameters<typeof webUtils.getPathForFile>[0]): string =>
      webUtils.getPathForFile(file)
  },
  clipboard: {
    writeText: (text: string): Promise<OperationResult> => ipcRenderer.invoke('app:copy-text', text)
  },
  ely: {
    getAccount: (): Promise<ElyAccountInfo | null> => ipcRenderer.invoke('ely:get-account'),
    restore: (): Promise<ElyAccountInfo | null> => ipcRenderer.invoke('ely:restore'),
    login: (request: ElyLoginRequest): Promise<ElyLoginResponse> =>
      ipcRenderer.invoke('ely:login', request),
    logout: (): Promise<OperationResult> => ipcRenderer.invoke('ely:logout')
  },
  meta: {
    getMinecraftVersions: (): Promise<MinecraftVersion[]> =>
      ipcRenderer.invoke('meta:minecraft-versions'),
    getLoaderVersions: (loader: ModLoader, gameVersion: string): Promise<LoaderVersion[]> =>
      ipcRenderer.invoke('meta:loader-versions', loader, gameVersion)
  },
  catalog: {
    search: (params: ModrinthSearchParams): Promise<ModrinthHit[]> =>
      ipcRenderer.invoke('catalog:search', params),
    resolveFile: (query: VersionFileQuery): Promise<ResolvedFile | null> =>
      ipcRenderer.invoke('catalog:resolve-file', query),
    download: (request: DownloadRequest): Promise<OperationResult> =>
      ipcRenderer.invoke('catalog:download', request),
    installModpack: (request: ModpackInstallRequest): Promise<ModpackInstallResult> =>
      ipcRenderer.invoke('catalog:install-modpack', request),
    getProjects: (ids: string[]): Promise<ProjectInfo[]> =>
      ipcRenderer.invoke('catalog:projects', ids)
  },
  content: {
    list: (buildId: string): Promise<ContentFile[]> => ipcRenderer.invoke('content:list', buildId),
    toggle: (request: ContentToggleRequest): Promise<OperationResult> =>
      ipcRenderer.invoke('content:toggle', request),
    remove: (request: DeleteContentRequest): Promise<OperationResult> =>
      ipcRenderer.invoke('content:delete', request),
    checkUpdate: (request: ContentUpdateRequest): Promise<ContentUpdateResult> =>
      ipcRenderer.invoke('content:check-update', request),
    applyUpdate: (request: ApplyContentUpdateRequest): Promise<OperationResult> =>
      ipcRenderer.invoke('content:apply-update', request),
    onChanged: (listener: () => void): (() => void) => subscribe('content:changed', listener)
  },
  game: {
    getState: (): Promise<GameSessionState> => ipcRenderer.invoke('game:get-state'),
    launch: (request: LaunchRequest): Promise<LaunchResult> =>
      ipcRenderer.invoke('game:launch', request),
    stop: (): Promise<OperationResult> => ipcRenderer.invoke('game:stop'),
    onProgress: (listener: (progress: LaunchProgress) => void): (() => void) =>
      subscribe('game:progress', listener),
    onLog: (listener: (entry: GameLogEntry) => void): (() => void) =>
      subscribe('game:log', listener),
    onState: (listener: (state: GameSessionState) => void): (() => void) =>
      subscribe('game:state', listener)
  },
  repair: {
    start: (buildId: string): Promise<RepairResult> =>
      ipcRenderer.invoke('repair:build', { buildId }),
    onProgress: (listener: (progress: LaunchProgress) => void): (() => void) =>
      subscribe('repair:progress', listener),
    onLog: (listener: (entry: GameLogEntry) => void): (() => void) =>
      subscribe('repair:log', listener)
  }
}

// Санитизированный API без внешних зависимостей — безопасно работает в песочнице.
const electronAPI = {
  process: {
    platform: process.platform,
    versions: process.versions
  }
}

// Use `contextBridge` APIs to expose Electron APIs to
// renderer only if context isolation is enabled, otherwise
// just add to the DOM global.
if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-ignore (define in dts)
  window.electron = electronAPI
  // @ts-ignore (define in dts)
  window.api = api
}
