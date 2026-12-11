export type {
  Build,
  ContentFile,
  ContentType,
  ContentUpdateResult,
  CreateBuildInput,
  ElyAccountInfo,
  ElyLoginRequest,
  ElyLoginResponse,
  GameLogEntry,
  GameLogStream,
  GameSessionState,
  ImportBuildRequest,
  ImportBuildResult,
  ImportFormat,
  ImportInspection,
  ImportProgress,
  ImportStage,
  InstallableKind,
  InstalledEntry,
  LauncherState,
  LaunchProgress,
  LaunchRequest,
  LaunchResult,
  LoaderVersion,
  MinecraftVersion,
  ModLoader,
  ModrinthHit,
  ModrinthSearchParams,
  OperationResult,
  ProjectInfo
} from '../../shared/types'

export type Theme = 'light' | 'dark' | 'winter' | 'newyear' | 'secret'

export type Tab = 'builds' | 'modrinth' | 'author' | 'settings'

export interface RepairState {
  buildId: string | null
  active: boolean
  percent: number
  detail: string | null
}
