import AdmZip from 'adm-zip'
import { spawn, type ChildProcess } from 'child_process'
import { createHash, randomBytes } from 'crypto'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
  type Dirent
} from 'fs'
import { dirname, join, resolve } from 'path'
import type { Build, GameLogStream, LaunchStage } from '../shared/types'
import { downloadFile, downloadMany, joinUrl, type DownloadItem } from './download'
import { AUTHLIB_INJECTOR_AGENT, ensureAuthlibInjector } from './ely'
import { safeJoin } from './files'
import { fetchJson } from './http'
import { tr } from './i18n'
import { ensureJava, requiredJavaMajor } from './java'
import type { ElyAccount } from './store'

const MANIFEST_URL = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'
const RESOURCE_URL = 'https://bmclapi2.bangbang93.com/assets'
const DEFAULT_LIBRARY_URL = 'https://libraries.minecraft.net/'

const OS_NAME =
  process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'osx' : 'linux'
const OS_ARCH = process.arch === 'x64' ? 'x86_64' : process.arch === 'ia32' ? 'x86' : process.arch

interface DownloadInfo {
  path?: string
  url: string
  sha1?: string
  size?: number
}

interface Rule {
  action: 'allow' | 'disallow'
  os?: { name?: string; arch?: string; version?: string }
  features?: Record<string, boolean>
}

type ArgumentValue = string | { rules?: Rule[]; value: string | string[] }

interface VersionLibrary {
  name: string
  url?: string
  downloads?: {
    artifact?: DownloadInfo
    classifiers?: Record<string, DownloadInfo>
  }
  natives?: Record<string, string>
  rules?: Rule[]
  extract?: { exclude?: string[] }
}

interface LoggingFileInfo extends DownloadInfo {
  id?: string
}

interface VersionFile {
  id: string
  type?: string
  mainClass?: string
  inheritsFrom?: string
  arguments?: { game?: ArgumentValue[]; jvm?: ArgumentValue[] }
  minecraftArguments?: string
  libraries?: VersionLibrary[]
  assetIndex?: { id: string; url: string; sha1?: string; size?: number }
  assets?: string
  downloads?: { client?: DownloadInfo }
  javaVersion?: { majorVersion?: number }
  logging?: { client?: { argument: string; file: LoggingFileInfo } }
}

interface VersionManifest {
  versions: Array<{ id: string; url: string }>
}

interface MavenCoordinate {
  group: string
  artifact: string
  key: string
  path: string
  classifier: string | null
}

interface NativeJob {
  destination: string
  exclude?: string[]
}

export interface LaunchProgressUpdate {
  stage: LaunchStage
  label: string
  detail: string | null
  percent: number
  indeterminate: boolean
}

const STAGES: Record<
  LaunchStage,
  { label: `launch.stage.${LaunchStage}`; start: number; end: number }
> = {
  prepare: { label: 'launch.stage.prepare', start: 0, end: 2 },
  metadata: { label: 'launch.stage.metadata', start: 2, end: 8 },
  java: { label: 'launch.stage.java', start: 8, end: 30 },
  loader: { label: 'launch.stage.loader', start: 30, end: 46 },
  libraries: { label: 'launch.stage.libraries', start: 46, end: 68 },
  assets: { label: 'launch.stage.assets', start: 68, end: 92 },
  launch: { label: 'launch.stage.launch', start: 92, end: 99 },
  running: { label: 'launch.stage.running', start: 100, end: 100 }
}

export class ProgressTracker {
  private previous = 0

  constructor(private readonly onUpdate: (update: LaunchProgressUpdate) => void) {}

  report(
    stage: LaunchStage,
    ratio: number,
    detail: string | null = null,
    indeterminate = false
  ): void {
    const range = STAGES[stage]
    const clamped = Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 0
    const overall = range.start + (range.end - range.start) * clamped
    const percent = Math.max(this.previous, Math.min(100, Math.round(overall)))
    this.previous = percent
    this.onUpdate({ stage, label: tr(range.label), detail, percent, indeterminate })
  }
}

function abortError(): Error {
  const error = new Error(tr('main.game.launchCancelled'))
  error.name = 'AbortError'
  return error
}

function assertActive(signal: AbortSignal): void {
  if (signal.aborted) throw abortError()
}

function formatMegabytes(bytes: number): string {
  const value = bytes ? (bytes / (1024 * 1024)).toFixed(1) : '0'
  return tr('size.mb', { size: value })
}

function rulesAllow(rules?: Rule[]): boolean {
  if (!rules || rules.length === 0) return true

  let allowed = false
  for (const rule of rules) {
    if (rule.os) {
      if (rule.os.name && rule.os.name !== OS_NAME) continue
      if (rule.os.arch && rule.os.arch !== OS_ARCH) continue
    }
    if (rule.features) {
      const values = Object.values(rule.features)
      if (values.some(Boolean)) continue
    }
    allowed = rule.action === 'allow'
  }
  return allowed
}

function parseLibraryName(name: string): MavenCoordinate {
  let base = name
  let extension = 'jar'
  const extensionIndex = base.indexOf('@')
  if (extensionIndex >= 0) {
    extension = base.slice(extensionIndex + 1)
    base = base.slice(0, extensionIndex)
  }

  const [group, artifact, version, classifier] = base.split(':')
  if (!group || !artifact || !version) {
    throw new Error(tr('main.error.invalidLibrary', { name }))
  }

  const file = `${artifact}-${version}${classifier ? `-${classifier}` : ''}.${extension}`
  return {
    group,
    artifact,
    key: `${group}:${artifact}`,
    classifier: classifier ?? null,
    path: `${group.replace(/\./g, '/')}/${artifact}/${version}/${file}`
  }
}

function resolveArtifact(library: VersionLibrary): DownloadInfo | null {
  const parsed = parseLibraryName(library.name)
  if (library.downloads?.artifact?.url) {
    return {
      ...library.downloads.artifact,
      path: library.downloads.artifact.path ?? parsed.path
    }
  }
  const base = library.url ?? DEFAULT_LIBRARY_URL
  return { url: joinUrl(base, parsed.path), path: parsed.path }
}

function isNativeLibrary(parsed: MavenCoordinate): boolean {
  if (parsed.classifier?.startsWith('natives-')) return true
  const suffix = `natives-${OS_NAME}`
  return !parsed.classifier && parsed.artifact.includes(suffix)
}

function resolveNative(library: VersionLibrary): { info: DownloadInfo; exclude?: string[] } | null {
  const parsed = parseLibraryName(library.name)
  const classifiers = library.downloads?.classifiers ?? {}

  if (library.natives) {
    const key = library.natives[OS_NAME]
    if (!key) return null
    const info =
      classifiers[key] ??
      classifiers[`${key}-64`] ??
      (OS_ARCH === 'x86_64' ? classifiers[`${key}-x86_64`] : undefined)
    if (!info?.url) return null
    return {
      info: { ...info, path: info.path ?? parseLibraryName(`${library.name}:${key}`).path },
      exclude: library.extract?.exclude
    }
  }

  if (isNativeLibrary(parsed)) {
    const classifier = parsed.classifier ?? `natives-${OS_NAME}`
    const info = library.downloads?.artifact ?? classifiers[classifier]
    if (!info?.url) return null
    return {
      info: { ...info, path: info.path ?? parsed.path },
      exclude: library.extract?.exclude
    }
  }

  return null
}

function dedupeLibraries(libraries: VersionLibrary[]): VersionLibrary[] {
  const seen = new Set<string>()
  const result: VersionLibrary[] = []
  for (const library of libraries) {
    if (seen.has(library.name)) continue
    seen.add(library.name)
    result.push(library)
  }
  return result
}

function mergeArguments(
  parent?: { game?: ArgumentValue[]; jvm?: ArgumentValue[] },
  child?: { game?: ArgumentValue[]; jvm?: ArgumentValue[] }
): { game: ArgumentValue[]; jvm: ArgumentValue[] } | undefined {
  if (!parent && !child) return undefined
  return {
    game: [...(parent?.game ?? []), ...(child?.game ?? [])],
    jvm: [...(parent?.jvm ?? []), ...(child?.jvm ?? [])]
  }
}

function mergeVersions(parent: VersionFile, child: VersionFile): VersionFile {
  return {
    ...parent,
    ...child,
    id: child.id || parent.id,
    mainClass: child.mainClass ?? parent.mainClass,
    inheritsFrom: undefined,
    libraries: dedupeLibraries([...(child.libraries ?? []), ...(parent.libraries ?? [])]),
    arguments: mergeArguments(parent.arguments, child.arguments),
    minecraftArguments: child.minecraftArguments ?? parent.minecraftArguments,
    assetIndex: child.assetIndex ?? parent.assetIndex,
    assets: child.assets ?? parent.assets,
    downloads: child.downloads ?? parent.downloads,
    javaVersion: child.javaVersion ?? parent.javaVersion,
    logging: child.logging?.client ? child.logging : parent.logging,
    type: child.type ?? parent.type
  }
}

async function fetchVanillaVersion(
  build: Build,
  sharedDir: string,
  tracker: ProgressTracker,
  signal: AbortSignal
): Promise<VersionFile> {
  const directory = join(sharedDir, 'versions', build.version)
  const jsonPath = join(directory, `${build.version}.json`)

  if (existsSync(jsonPath)) {
    try {
      return JSON.parse(readFileSync(jsonPath, 'utf8')) as VersionFile
    } catch {
      // Cache is corrupt, fetch a fresh copy below.
    }
  }

  tracker.report('metadata', 0.05, `Minecraft ${build.version}`)
  const manifest = await fetchJson<VersionManifest>(MANIFEST_URL, signal)
  tracker.report('metadata', 0.15, tr('main.mc.manifest'))
  const entry = manifest.versions.find((version) => version.id === build.version)
  if (!entry) {
    throw new Error(tr('main.error.versionNotFound', { version: build.version }))
  }

  assertActive(signal)
  const json = await fetchJson<VersionFile>(entry.url, signal)
  mkdirSync(directory, { recursive: true })
  writeFileSync(jsonPath, JSON.stringify(json, null, 2), 'utf8')
  return json
}

function matchesLoaderProfile(json: VersionFile, build: Build): boolean {
  if (json.inheritsFrom !== build.version) return false
  if (!build.loaderVersion) return false

  const id = json.id.toLowerCase()
  switch (build.loader) {
    case 'Fabric':
      if (!id.includes('fabric-loader')) return false
      break
    case 'Quilt':
      if (!id.includes('quilt-loader')) return false
      break
    case 'Forge':
      if (!id.includes('forge') || id.includes('neoforge')) return false
      break
    case 'NeoForge':
      if (!id.includes('forge')) return false
      break
    default:
      return false
  }

  const parts = build.loaderVersion.split('-').filter(Boolean)
  return parts.every((part) => json.id.includes(part))
}

function findLoaderProfile(sharedDir: string, build: Build, notBefore = 0): VersionFile | null {
  const versionsDir = join(sharedDir, 'versions')
  if (!existsSync(versionsDir)) return null

  let best: { json: VersionFile; mtime: number } | null = null
  for (const entry of readdirSync(versionsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const jsonPath = join(versionsDir, entry.name, `${entry.name}.json`)
    if (!existsSync(jsonPath)) continue
    try {
      const mtime = statSync(jsonPath).mtimeMs
      if (mtime < notBefore) continue
      const json = JSON.parse(readFileSync(jsonPath, 'utf8')) as VersionFile
      if (!matchesLoaderProfile(json, build)) continue
      if (!best || mtime > best.mtime) best = { json, mtime }
    } catch {
      // Ignore incomplete profiles written by older attempts.
    }
  }

  return best?.json ?? null
}

async function fetchLoaderProfile(
  build: Build,
  sharedDir: string,
  tracker: ProgressTracker,
  signal: AbortSignal
): Promise<VersionFile> {
  if (!build.loaderVersion) {
    throw new Error(tr('main.error.loaderVersionMissing', { loader: build.loader }))
  }

  const cached = findLoaderProfile(sharedDir, build)
  if (cached) return cached

  const base =
    build.loader === 'Quilt'
      ? 'https://meta.quiltmc.org/v3/versions/loader'
      : 'https://meta.fabricmc.net/v2/versions/loader'
  const expectedId = `${build.loader.toLowerCase()}-loader-${build.loaderVersion}-${build.version}`
  const url = `${base}/${encodeURIComponent(build.version)}/${encodeURIComponent(
    build.loaderVersion
  )}/profile/json`

  tracker.report('metadata', 0.35, `${build.loader} ${build.loaderVersion}`)
  const json = await fetchJson<VersionFile>(url, signal)
  const id = json.id || expectedId
  const directory = join(sharedDir, 'versions', id)
  mkdirSync(directory, { recursive: true })
  writeFileSync(join(directory, `${id}.json`), JSON.stringify(json, null, 2), 'utf8')
  return { ...json, id }
}

interface InstallerInfo {
  url: string
  fileName: string
}

function getInstallerInfo(build: Build): InstallerInfo | null {
  if (build.loader !== 'Forge' && build.loader !== 'NeoForge') return null
  const version = build.loaderVersion
  if (!version) {
    throw new Error(tr('main.error.loaderVersionMissing', { loader: build.loader }))
  }

  if (build.loader === 'Forge') {
    return {
      url: `https://maven.minecraftforge.net/net/minecraftforge/forge/${version}/forge-${version}-installer.jar`,
      fileName: `forge-${version}-installer.jar`
    }
  }

  if (build.version === '1.20.1') {
    return {
      url: `https://maven.neoforged.net/releases/net/neoforged/forge/${version}/forge-${version}-installer.jar`,
      fileName: `forge-${version}-installer.jar`
    }
  }

  return {
    url: `https://maven.neoforged.net/releases/net/neoforged/neoforge/${version}/neoforge-${version}-installer.jar`,
    fileName: `neoforge-${version}-installer.jar`
  }
}

async function ensureInstaller(
  info: InstallerInfo,
  sharedDir: string,
  tracker: ProgressTracker,
  signal: AbortSignal
): Promise<string> {
  const loadersDir = join(sharedDir, 'loaders')
  mkdirSync(loadersDir, { recursive: true })
  const installerPath = join(loadersDir, info.fileName)

  if (existsSync(installerPath) && statSync(installerPath).size > 1024) {
    tracker.report('metadata', 0.9, info.fileName)
    return installerPath
  }

  tracker.report('metadata', 0.7, tr('main.mc.downloading', { name: info.fileName }), true)
  await downloadFile(info.url, installerPath, {
    signal,
    onProgress: (received, total) => {
      if (total > 0) {
        tracker.report(
          'metadata',
          0.7 + Math.min(0.3, (received / total) * 0.3),
          `${info.fileName}: ${formatMegabytes(received)}`
        )
      } else {
        tracker.report('metadata', 0.85, `${info.fileName}: ${formatMegabytes(received)}`, true)
      }
    }
  })

  return installerPath
}

function pipeLines(stream: NodeJS.ReadableStream | null, onLine: (line: string) => void): void {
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

async function runInstaller(
  build: Build,
  installerPath: string,
  sharedDir: string,
  javaPath: string,
  tracker: ProgressTracker,
  signal: AbortSignal,
  onLog: (stream: GameLogStream, line: string) => void
): Promise<VersionFile> {
  const profilesPath = join(sharedDir, 'launcher_profiles.json')
  if (!existsSync(profilesPath)) {
    writeFileSync(
      profilesPath,
      JSON.stringify({ profiles: {}, settings: {}, version: 3 }, null, 2),
      'utf8'
    )
  }

  const loaderDir = join(sharedDir, 'loaders')
  mkdirSync(loaderDir, { recursive: true })
  const startedAt = Date.now()

  tracker.report('loader', 0.02, `${build.loader} ${build.loaderVersion}`, true)
  onLog(
    'system',
    tr('main.mc.installingLoader', {
      loader: build.loader,
      version: build.loaderVersion ?? ''
    })
  )

  await new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(abortError())
      return
    }

    const child = spawn(javaPath, ['-jar', installerPath, '--installClient', sharedDir], {
      cwd: loaderDir,
      windowsHide: true
    })

    const tail: string[] = []
    let settled = false
    let timer: NodeJS.Timeout | null = null
    const started = Date.now()

    const cleanup = (): void => {
      if (timer) clearInterval(timer)
      timer = null
      signal.removeEventListener('abort', onAbort)
    }

    const finish = (error?: Error): void => {
      if (settled) return
      settled = true
      cleanup()
      if (error) reject(error)
      else resolve()
    }

    const onAbort = (): void => {
      try {
        child.kill()
      } catch {
        // The installer may already have exited.
      }
      finish(abortError())
    }

    signal.addEventListener('abort', onAbort, { once: true })

    timer = setInterval(() => {
      const elapsed = (Date.now() - started) / 1000
      const ratio = Math.min(0.88, elapsed / (elapsed + 25))
      tracker.report('loader', ratio, `${build.loader} ${build.loaderVersion}`, true)
    }, 800)

    const handleLine = (line: string): void => {
      const trimmed = line.trim()
      if (!trimmed) return
      tail.push(trimmed)
      if (tail.length > 40) tail.shift()
      if (!/^\s{2,}/.test(line)) {
        onLog('system', `[${build.loader}] ${trimmed}`)
      }
    }

    pipeLines(child.stdout, handleLine)
    pipeLines(child.stderr, handleLine)

    child.on('error', (error) => finish(error))
    child.on('close', (code) => {
      if (code === 0) {
        const installed = tr('main.mc.loaderInstalled', { loader: build.loader })
        tracker.report('loader', 1, installed)
        onLog('system', installed)
        finish()
        return
      }

      const details = tail.slice(-8).join(' | ')
      const exitCode = code ?? tr('main.mc.pidUnknown')
      finish(
        new Error(
          details
            ? tr('main.mc.loaderExitDetails', { loader: build.loader, code: exitCode, details })
            : tr('main.mc.loaderExit', { loader: build.loader, code: exitCode })
        )
      )
    })
  })

  const generated =
    findLoaderProfile(sharedDir, build, startedAt) ?? findLoaderProfile(sharedDir, build)
  if (!generated) {
    throw new Error(tr('main.error.loaderProfileMissing', { loader: build.loader }))
  }

  onLog('system', tr('main.mc.loaderProfile', { id: generated.id }))
  return generated
}

function collectLibraryJobs(
  libraries: VersionLibrary[],
  sharedDir: string
): { jobs: DownloadItem[]; classpath: string[]; natives: NativeJob[] } {
  const jobs = new Map<string, DownloadItem>()
  const classpath: string[] = []
  const classpathKeys = new Set<string>()
  const natives: NativeJob[] = []

  for (const library of libraries) {
    if (!rulesAllow(library.rules)) continue

    const parsed = parseLibraryName(library.name)
    const native = resolveNative(library)
    if (native?.info.url) {
      const destination = safeJoin(join(sharedDir, 'libraries'), native.info.path ?? parsed.path)
      jobs.set(destination, {
        url: native.info.url,
        destination,
        size: native.info.size
      })
      natives.push({ destination, exclude: native.exclude })
    }

    const explicitNative = isNativeLibrary(parsed)
    if (explicitNative) continue

    const artifact = resolveArtifact(library)
    if (!artifact?.url) continue
    const destination = safeJoin(join(sharedDir, 'libraries'), artifact.path ?? parsed.path)
    jobs.set(destination, {
      url: artifact.url,
      destination,
      size: artifact.size
    })

    if (!classpathKeys.has(parsed.key)) {
      classpathKeys.add(parsed.key)
      classpath.push(destination)
    }
  }

  return { jobs: [...jobs.values()], classpath, natives }
}

function collectLibraryJars(directory: string): string[] {
  const jars: string[] = []

  const walk = (current: string): void => {
    let entries: Dirent[]
    try {
      entries = readdirSync(current, { withFileTypes: true })
    } catch {
      return
    }

    for (const entry of entries) {
      const full = resolve(join(current, entry.name))
      if (entry.isDirectory()) {
        walk(full)
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.jar')) {
        jars.push(full)
      }
    }
  }

  walk(directory)
  return jars
}

function uniquePaths(paths: string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []

  for (const path of paths) {
    const key = process.platform === 'win32' ? path.toLowerCase() : path
    if (seen.has(key)) continue
    seen.add(key)
    result.push(path)
  }

  return result
}

function extractNatives(job: NativeJob, nativesDir: string): void {
  if (!existsSync(job.destination)) return
  const zip = new AdmZip(job.destination)
  const excludes = job.exclude ?? []

  for (const entry of zip.getEntries()) {
    if (entry.isDirectory) continue
    if (entry.entryName.startsWith('META-INF/')) continue
    if (
      excludes.some((pattern) => entry.entryName === pattern || entry.entryName.startsWith(pattern))
    ) {
      continue
    }

    const destination = safeJoin(nativesDir, entry.entryName)
    mkdirSync(dirname(destination), { recursive: true })
    writeFileSync(destination, entry.getData())
  }
}

async function ensureClientJar(
  vanilla: VersionFile,
  sharedDir: string,
  tracker: ProgressTracker,
  signal: AbortSignal
): Promise<string> {
  const directory = join(sharedDir, 'versions', vanilla.id)
  const jarPath = join(directory, `${vanilla.id}.jar`)
  const client = vanilla.downloads?.client

  if (!client?.url) {
    if (existsSync(jarPath)) return jarPath
    throw new Error(tr('main.error.clientUrlMissing'))
  }

  if (existsSync(jarPath) && (!client.size || statSync(jarPath).size === client.size)) {
    return jarPath
  }

  tracker.report('libraries', 0.01, tr('main.mc.clientDetail'))
  await downloadFile(client.url, jarPath, {
    signal,
    expectedSize: client.size,
    onProgress: (received, total) => {
      const ratio = total > 0 ? Math.min(0.08, 0.01 + (received / total) * 0.07) : 0.04
      tracker.report('libraries', ratio, tr('main.mc.clientDetail'))
    }
  })
  return jarPath
}

async function downloadLibraries(
  version: VersionFile,
  sharedDir: string,
  nativesDir: string,
  tracker: ProgressTracker,
  signal: AbortSignal
): Promise<string[]> {
  tracker.report('libraries', 0.1, tr('main.mc.librariesDetail'))
  const collected = collectLibraryJobs(version.libraries ?? [], sharedDir)

  await downloadMany(collected.jobs, {
    concurrency: 8,
    signal,
    onProgress: (done, total) => {
      const ratio = total > 0 ? 0.1 + (done / total) * 0.8 : 0.9
      tracker.report('libraries', ratio, tr('main.mc.librariesProgress', { done, total }))
    }
  })

  tracker.report('libraries', 0.92, tr('main.mc.extractingNatives'))
  for (const native of collected.natives) extractNatives(native, nativesDir)
  tracker.report('libraries', 1, tr('main.mc.librariesReady'))
  return collected.classpath
}

async function ensureLoggingConfig(
  version: VersionFile,
  sharedDir: string,
  signal: AbortSignal
): Promise<string | null> {
  const client = version.logging?.client
  if (!client?.file?.url) return null

  const fileName = client.file.id ?? `${version.id}-log4j.xml`
  const destination = join(sharedDir, 'assets', 'log_configs', fileName)
  if (!existsSync(destination)) {
    await downloadFile(client.file.url, destination, {
      signal,
      expectedSize: client.file.size
    })
  }
  return client.argument.replace('${path}', destination)
}

interface AssetResult {
  root: string
  indexName: string
}

async function downloadAssets(
  vanilla: VersionFile,
  sharedDir: string,
  tracker: ProgressTracker,
  signal: AbortSignal
): Promise<AssetResult> {
  const assetsRoot = join(sharedDir, 'assets')
  const index = vanilla.assetIndex

  if (!index?.url) {
    return { root: assetsRoot, indexName: vanilla.assets ?? 'legacy' }
  }

  tracker.report('assets', 0.02, tr('main.mc.assetsIndex'))
  const indexPath = join(assetsRoot, 'indexes', `${index.id}.json`)
  if (!existsSync(indexPath)) {
    await downloadFile(index.url, indexPath, { signal, expectedSize: index.size })
  }

  const parsed = JSON.parse(readFileSync(indexPath, 'utf8')) as {
    objects?: Record<string, { hash: string; size: number }>
  }
  const objects = Object.entries(parsed.objects ?? {})

  const jobs: DownloadItem[] = objects.map(([, object]) => {
    const subhash = object.hash.slice(0, 2)
    return {
      url: `${RESOURCE_URL}/${subhash}/${object.hash}`,
      destination: join(assetsRoot, 'objects', subhash, object.hash),
      size: object.size
    }
  })

  if (jobs.length) {
    await downloadMany(jobs, {
      concurrency: 12,
      signal,
      onProgress: (done, total) => {
        tracker.report(
          'assets',
          total > 0 ? done / total : 1,
          tr('main.mc.assetsProgress', { done, total })
        )
      }
    })
  } else {
    tracker.report('assets', 1, tr('main.mc.assetsReady'))
  }

  if (vanilla.assets === 'legacy' || vanilla.assets === 'pre-1.6') {
    tracker.report('assets', 0.97, tr('main.mc.legacyAssets'))
    const virtualRoot = join(assetsRoot, 'virtual', 'legacy')
    for (const [name, object] of objects) {
      const source = join(assetsRoot, 'objects', object.hash.slice(0, 2), object.hash)
      const destination = safeJoin(virtualRoot, name)
      if (!existsSync(destination)) {
        mkdirSync(dirname(destination), { recursive: true })
        copyFileSync(source, destination)
      }
    }
    return { root: virtualRoot, indexName: vanilla.assets ?? 'legacy' }
  }

  return { root: assetsRoot, indexName: index.id }
}

function expandValue(value: string, placeholders: Record<string, string>): string {
  return value.replace(/\$\{([^}]+)\}/g, (match, key: string) => placeholders[key] ?? match)
}

function expandArguments(values: ArgumentValue[], placeholders: Record<string, string>): string[] {
  const result: string[] = []

  for (const value of values) {
    if (typeof value === 'string') {
      result.push(expandValue(value, placeholders))
      continue
    }
    if (!value || typeof value !== 'object' || !rulesAllow(value.rules)) continue

    const entries = Array.isArray(value.value) ? value.value : [value.value]
    for (const entry of entries) {
      if (typeof entry === 'string') result.push(expandValue(entry, placeholders))
    }
  }

  return result
}

function splitLegacyArguments(value?: string): ArgumentValue[] {
  if (!value) return []
  return value.split(/\s+/).filter(Boolean)
}

function offlineUuid(nickname: string): string {
  const hash = createHash('md5').update(`OfflinePlayer:${nickname}`, 'utf8').digest()
  hash[6] = (hash[6] & 0x0f) | 0x30
  hash[8] = (hash[8] & 0x3f) | 0x80
  const hex = hash.toString('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(
    16,
    20
  )}-${hex.slice(20)}`
}

// Aikar's Flags — стандартный набор для G1GC, снижающий паузы и лаги сервера/клиента.
const AIKAR_FLAGS = [
  '-XX:+UseG1GC',
  '-XX:+ParallelRefProcEnabled',
  '-XX:MaxGCPauseMillis=200',
  '-XX:+UnlockExperimentalVMOptions',
  '-XX:+DisableExplicitGC',
  '-XX:+AlwaysPreTouch',
  '-XX:G1NewSizePercent=30',
  '-XX:G1MaxNewSizePercent=40',
  '-XX:G1HeapRegionSize=8M',
  '-XX:G1ReservePercent=20',
  '-XX:G1HeapWastePercent=5',
  '-XX:G1MixedGCCountTarget=4',
  '-XX:InitiatingHeapOccupancyPercent=15',
  '-XX:G1MixedGCLiveThresholdPercent=90',
  '-XX:G1RSetUpdatingPauseTimePercent=5',
  '-XX:SurvivorRatio=32',
  '-XX:+PerfDisableSharedMem',
  '-XX:MaxTenuringThreshold=1',
  '-Dusing.aikars.flags=https://mcflags.emc.gs',
  '-Daikars.new.flags=true'
]

interface CommandContext {
  build: Build
  merged: VersionFile
  nickname: string
  memoryMb: number
  launcherVersion: string
  gameDir: string
  sharedDir: string
  instanceDir: string
  classpath: string[]
  clientJar: string
  nativesDir: string
  assetsRoot: string
  assetIndexName: string
  loggingArgument: string | null
  ely: ElyAccount | null
  authlibInjector: string | null
  aikarFlags?: boolean
}

interface LaunchCommand {
  args: string[]
  classpath: string
  javaLibraryPath: string
}

function buildLaunchCommand(context: CommandContext): LaunchCommand {
  if (!context.merged.mainClass) {
    throw new Error(tr('main.error.mainClassMissing'))
  }

  const separator = process.platform === 'win32' ? ';' : ':'
  const nativesDir = resolve(context.nativesDir)
  const libraryDir = resolve(join(context.sharedDir, 'libraries'))
  const clientJar = resolve(context.clientJar)
  const classpath = uniquePaths([
    ...context.classpath.map((entry) => resolve(entry)),
    ...collectLibraryJars(libraryDir),
    clientJar
  ]).join(separator)
  const ely = context.ely
  const uuid = (ely ? ely.uuid : offlineUuid(context.nickname)).replace(/-/g, '')
  const token = ely ? ely.accessToken : randomBytes(16).toString('hex')
  const username = ely ? ely.username : context.nickname
  const memory = Math.max(1024, Math.min(16384, Math.round(context.memoryMb)))

  const placeholders: Record<string, string> = {
    auth_player_name: username,
    auth_uuid: uuid,
    auth_access_token: token,
    auth_session: token,
    auth_xuid: '',
    clientid: '',
    user_type: ely ? 'mojang' : 'legacy',
    user_properties: '{}',
    version_name: context.merged.id,
    version_type: context.merged.type ?? 'release',
    game_directory: resolve(context.instanceDir),
    assets_root: resolve(context.assetsRoot),
    game_assets: resolve(context.assetsRoot),
    assets_index_name: context.assetIndexName,
    natives_directory: nativesDir,
    library_directory: libraryDir,
    classpath,
    classpath_separator: separator,
    launcher_name: 'AxiLauncher',
    launcher_version: context.launcherVersion,
    resolution_width: '856',
    resolution_height: '482',
    quickPlayPath: '',
    quickPlaySingleplayer: '',
    quickPlayMultiplayer: '',
    quickPlayRealms: ''
  }

  const jvmValues = context.merged.arguments?.jvm?.length
    ? context.merged.arguments.jvm
    : ['-Djava.library.path=${natives_directory}', '-cp', '${classpath}']
  const gameValues = context.merged.arguments?.game?.length
    ? context.merged.arguments.game
    : splitLegacyArguments(context.merged.minecraftArguments)

  const jvmArguments = expandArguments(jvmValues, placeholders).filter(
    (argument) => !argument.startsWith('-Djava.library.path=')
  )
  jvmArguments.push(`-Djava.library.path=${nativesDir}`)
  const hasClasspath = jvmArguments.some(
    (argument) =>
      argument === '-cp' ||
      argument === '-classpath' ||
      argument.startsWith('-cp=') ||
      argument.startsWith('-classpath=')
  )
  if (!hasClasspath) {
    jvmArguments.push('-cp', classpath)
  }
  if (
    context.loggingArgument &&
    !jvmArguments.some((argument) => argument.startsWith('-Dlog4j.configurationFile='))
  ) {
    jvmArguments.push(context.loggingArgument)
  }

  const gameArguments = expandArguments(gameValues, placeholders)

  const args: string[] = []
  if (ely && context.authlibInjector) {
    args.push(`-javaagent:${resolve(context.authlibInjector)}=${AUTHLIB_INJECTOR_AGENT}`)
  }
  args.push(
    `-Xmx${memory}M`,
    `-Xms${memory}M`,
    '-Dfile.encoding=UTF-8',
    '-Dstdout.encoding=UTF-8',
    '-Dstderr.encoding=UTF-8'
  )
  if (context.aikarFlags) {
    args.push(...AIKAR_FLAGS)
  }
  args.push(...jvmArguments, context.merged.mainClass, ...gameArguments)

  return {
    args,
    classpath,
    javaLibraryPath: nativesDir
  }
}

export interface LaunchMinecraftOptions {
  build: Build
  gameDir: string
  nickname: string
  memoryMb: number
  launcherVersion: string
  signal: AbortSignal
  tracker: ProgressTracker
  onLog: (stream: GameLogStream, line: string) => void
  ely?: ElyAccount | null
  aikarFlags?: boolean
}

export interface LaunchMinecraftResult {
  child: ChildProcess
  versionId: string
  javaPath: string
}

export interface PrepareMinecraftOptions {
  build: Build
  gameDir: string
  signal: AbortSignal
  tracker: ProgressTracker
  onLog: (stream: GameLogStream, line: string) => void
}

export interface PreparedMinecraft {
  sharedDir: string
  instanceDir: string
  nativesDir: string
  merged: VersionFile
  classpath: string[]
  clientJar: string
  assets: AssetResult
  loggingArgument: string | null
  javaPath: string
}

async function prepareMinecraft(options: PrepareMinecraftOptions): Promise<PreparedMinecraft> {
  const { build, gameDir, signal, tracker, onLog } = options
  const sharedDir = resolve(join(gameDir, 'shared'))
  const instanceDir = resolve(build.dir)
  const nativesDir = resolve(join(sharedDir, 'natives', build.version))

  mkdirSync(join(sharedDir, 'versions'), { recursive: true })
  mkdirSync(join(sharedDir, 'libraries'), { recursive: true })
  mkdirSync(join(sharedDir, 'assets'), { recursive: true })
  mkdirSync(instanceDir, { recursive: true })
  mkdirSync(nativesDir, { recursive: true })

  assertActive(signal)
  onLog('system', `Minecraft ${build.version}, ${build.loader}`)

  const vanilla = await fetchVanillaVersion(build, sharedDir, tracker, signal)
  let loaderProfile: VersionFile | null = null
  let installer: InstallerInfo | null = null
  let installerPath: string | null = null

  if (build.loader === 'Fabric' || build.loader === 'Quilt') {
    loaderProfile = await fetchLoaderProfile(build, sharedDir, tracker, signal)
  } else if (build.loader === 'Forge' || build.loader === 'NeoForge') {
    loaderProfile = findLoaderProfile(sharedDir, build)
    if (!loaderProfile) {
      installer = getInstallerInfo(build)
      if (installer) {
        installerPath = await ensureInstaller(installer, sharedDir, tracker, signal)
      }
    }
  }

  const javaMajor = requiredJavaMajor(build.version, vanilla.javaVersion)
  const javaPath = await ensureJava(javaMajor, gameDir, signal, (ratio, detail, indeterminate) => {
    tracker.report('java', ratio, detail, indeterminate)
  })
  onLog('system', `Java ${javaMajor}: ${javaPath}`)

  if (installer && installerPath) {
    loaderProfile = await runInstaller(
      build,
      installerPath,
      sharedDir,
      javaPath,
      tracker,
      signal,
      onLog
    )
  }

  if (!loaderProfile && build.loader !== 'Vanilla') {
    throw new Error(tr('main.error.loaderInstallFailed', { loader: build.loader }))
  }

  const merged = loaderProfile ? mergeVersions(vanilla, loaderProfile) : vanilla
  assertActive(signal)

  const clientJar = await ensureClientJar(vanilla, sharedDir, tracker, signal)
  const classpath = await downloadLibraries(merged, sharedDir, nativesDir, tracker, signal)
  const loggingArgument = await ensureLoggingConfig(merged, sharedDir, signal)
  const assets = await downloadAssets(vanilla, sharedDir, tracker, signal)
  assertActive(signal)

  return {
    sharedDir,
    instanceDir,
    nativesDir,
    merged,
    classpath,
    clientJar,
    assets,
    loggingArgument,
    javaPath
  }
}

function resetDownloadCache(
  build: Build,
  sharedDir: string,
  onLog: (stream: GameLogStream, line: string) => void
): void {
  // Клиент и нативы этой версии, а также общий кэш библиотек и ассетов.
  const targets = [
    join(sharedDir, 'versions', build.version),
    join(sharedDir, 'natives', build.version),
    join(sharedDir, 'libraries'),
    join(sharedDir, 'assets')
  ]

  for (const target of targets) {
    rmSync(target, { recursive: true, force: true })
  }

  onLog('system', tr('main.mc.cacheCleared'))
}

/**
 * Переустанавливает элементы сборки: сбрасывает кэш клиента, библиотек и ассетов
 * и заново прогоняет установку, не запуская саму игру.
 */
export async function repairMinecraft(options: PrepareMinecraftOptions): Promise<void> {
  const { build, gameDir, signal, tracker, onLog } = options
  const sharedDir = join(gameDir, 'shared')

  tracker.report('prepare', 0.2, tr('main.mc.cacheClearing'), true)
  onLog('system', tr('main.mc.repairing'))
  assertActive(signal)
  resetDownloadCache(build, sharedDir, onLog)
  tracker.report('prepare', 1, tr('main.mc.cacheClearedShort'))

  await prepareMinecraft(options)

  tracker.report('running', 1, tr('main.mc.repaired'))
}

export async function launchMinecraft(
  options: LaunchMinecraftOptions
): Promise<LaunchMinecraftResult> {
  const { build, gameDir, nickname, memoryMb, launcherVersion, signal, tracker, onLog } = options
  const ely = options.ely ?? null
  const prepared = await prepareMinecraft(options)
  assertActive(signal)

  let authlibInjector: string | null = null
  if (ely) {
    authlibInjector = await ensureAuthlibInjector(tracker, signal, onLog)
    assertActive(signal)
  }

  tracker.report('launch', 0.15, tr('main.mc.buildingArgs'))
  const command = buildLaunchCommand({
    build,
    merged: prepared.merged,
    nickname,
    memoryMb,
    launcherVersion,
    gameDir,
    sharedDir: prepared.sharedDir,
    instanceDir: prepared.instanceDir,
    classpath: prepared.classpath,
    clientJar: prepared.clientJar,
    nativesDir: prepared.nativesDir,
    assetsRoot: prepared.assets.root,
    assetIndexName: prepared.assets.indexName,
    loggingArgument: prepared.loggingArgument,
    ely,
    authlibInjector,
    aikarFlags: options.aikarFlags !== false
  })

  tracker.report('launch', 0.8, tr('main.mc.launchingJava'))
  onLog('system', tr('main.mc.launchingMinecraft'))

  console.log(`[LAUNCH DEBUG] Java Library Path: ${command.javaLibraryPath}`)
  console.log(`[LAUNCH DEBUG] Classpath (first 200 chars): ${command.classpath.slice(0, 200)}`)

  const child = spawn(prepared.javaPath, command.args, {
    cwd: prepared.instanceDir,
    env: { ...process.env },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  })

  tracker.report(
    'running',
    1,
    tr('main.mc.pid', {
      pid: child.pid ?? tr('main.mc.pidUnknown')
    })
  )
  return { child, versionId: prepared.merged.id, javaPath: prepared.javaPath }
}
