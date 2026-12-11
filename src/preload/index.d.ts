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

interface ElectronAPI {
  process: {
    platform: string
    versions: {
      electron: string
      chrome: string
      node: string
    }
  }
}

interface WindowControls {
  minimize: () => void
  toggleMaximize: () => void
  close: () => void
}

interface AxiApi {
  windowControls: WindowControls
  launcher: {
    getState: () => Promise<LauncherState>
    setLocale: (locale: Locale) => Promise<OperationResult>
    chooseGameDir: () => Promise<string | null>
    createBuild: (input: CreateBuildInput) => Promise<Build>
    deleteBuild: (id: string) => Promise<OperationResult>
    openInstance: (id: string) => Promise<OperationResult>
    openGameDir: () => Promise<OperationResult>
    getInstalled: (buildId: string) => Promise<InstalledEntry[]>
    chooseImportFile: () => Promise<string | null>
    inspectImport: (archivePath: string) => Promise<ImportInspection>
    isBuildNameTaken: (name: string) => Promise<boolean>
    importBuild: (request: ImportBuildRequest) => Promise<ImportBuildResult>
    onImportProgress: (listener: (progress: ImportProgress) => void) => () => void
  }
  files: {
    getPathForFile: (file: File) => string
  }
  clipboard: {
    writeText: (text: string) => Promise<OperationResult>
  }
  ely: {
    getAccount: () => Promise<ElyAccountInfo | null>
    restore: () => Promise<ElyAccountInfo | null>
    login: (request: ElyLoginRequest) => Promise<ElyLoginResponse>
    logout: () => Promise<OperationResult>
  }
  meta: {
    getMinecraftVersions: () => Promise<MinecraftVersion[]>
    getLoaderVersions: (loader: ModLoader, gameVersion: string) => Promise<LoaderVersion[]>
  }
  catalog: {
    search: (params: ModrinthSearchParams) => Promise<ModrinthHit[]>
    resolveFile: (query: VersionFileQuery) => Promise<ResolvedFile | null>
    download: (request: DownloadRequest) => Promise<OperationResult>
    installModpack: (request: ModpackInstallRequest) => Promise<ModpackInstallResult>
    getProjects: (ids: string[]) => Promise<ProjectInfo[]>
  }
  content: {
    list: (buildId: string) => Promise<ContentFile[]>
    toggle: (request: ContentToggleRequest) => Promise<OperationResult>
    remove: (request: DeleteContentRequest) => Promise<OperationResult>
    checkUpdate: (request: ContentUpdateRequest) => Promise<ContentUpdateResult>
    applyUpdate: (request: ApplyContentUpdateRequest) => Promise<OperationResult>
    onChanged: (listener: () => void) => () => void
  }
  game: {
    getState: () => Promise<GameSessionState>
    launch: (request: LaunchRequest) => Promise<LaunchResult>
    stop: () => Promise<OperationResult>
    onProgress: (listener: (progress: LaunchProgress) => void) => () => void
    onLog: (listener: (entry: GameLogEntry) => void) => () => void
    onState: (listener: (state: GameSessionState) => void) => () => void
  }
  repair: {
    start: (buildId: string) => Promise<RepairResult>
    onProgress: (listener: (progress: LaunchProgress) => void) => () => void
    onLog: (listener: (entry: GameLogEntry) => void) => () => void
  }
}

declare global {
  interface Window {
    electron: ElectronAPI
    api: AxiApi
  }
}
