import {
  copyFileSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync
} from 'fs'
import { tmpdir } from 'os'
import { basename, dirname, extname, join, relative, resolve, sep } from 'path'
import { Transform } from 'stream'
import { pipeline } from 'stream/promises'
import * as unzipper from 'unzipper'
import type {
  Build,
  ImportBuildRequest,
  ImportBuildResult,
  ImportFormat,
  ImportInspection,
  ImportProgress,
  ModLoader,
  ModpackIndex
} from '../shared/types'
import {
  createBuild,
  deleteBuild,
  downloadFile,
  instancesRoot,
  safeJoin,
  sanitizeFolderName
} from './files'
import { tr } from './i18n'
import { loadStore } from './store'

const loaderKeys: Record<string, ModLoader> = {
  'fabric-loader': 'Fabric',
  forge: 'Forge',
  neoforge: 'NeoForge',
  'quilt-loader': 'Quilt'
}

const skipNames = new Set([
  'manifest.json',
  'modrinth.index.json',
  '.git',
  '.github',
  '__MACOSX',
  'overrides',
  'client-overrides',
  '.DS_Store'
])

// Папки, которые являются содержимым инстанса, а не «обёрткой» архива.
// Если архив состоит только из одной такой папки (например, только mods),
// её нельзя считать корневой обёрткой — иначе моды окажутся вне mods.
const contentDirNames = new Set([
  'mods',
  'config',
  'resourcepacks',
  'shaderpacks',
  'saves',
  'datapacks',
  'scripts',
  'kubejs',
  'defaultconfigs',
  'server-resource-packs',
  'crash-reports',
  'logs'
])

// Каталоги, которые не следует сканировать в поисках папки mods.
const modsScanSkip = new Set(['overrides', 'client-overrides', '.git', '.github', '__MACOSX'])

interface ImportMeta {
  name: string | null
  version: string | null
  loader: ModLoader | null
  loaderVersion: string | null
}

function normalizeName(name: string): string {
  return name.replace(/\\/g, '/').replace(/^\/+/, '')
}

function isJunk(name: string): boolean {
  return (
    name.startsWith('__MACOSX/') ||
    name === '.DS_Store' ||
    name.endsWith('/.DS_Store') ||
    name.endsWith('/Thumbs.db')
  )
}

const PROGRESS_THROTTLE_MS = 120

function extractableFiles(files: unzipper.File[]): unzipper.File[] {
  return files.filter((entry) => {
    if (entry.type !== 'File') return false
    const path = normalizeName(entry.path)
    return Boolean(path) && !isJunk(path)
  })
}

async function extractArchive(
  archivePath: string,
  destinationRoot: string,
  onProgress: (progress: ImportProgress) => void
): Promise<void> {
  const directory = await unzipper.Open.file(archivePath)
  const files = extractableFiles(directory.files)
  if (files.length === 0) {
    throw new Error(tr('main.error.importEmpty'))
  }

  const totalBytes = files.reduce((sum, entry) => sum + (entry.uncompressedSize || 0), 0)
  let processedBytes = 0
  let lastReport = 0

  const report = (force = false): void => {
    const now = Date.now()
    if (!force && now - lastReport < PROGRESS_THROTTLE_MS) return
    lastReport = now
    onProgress({
      stage: 'extract',
      percent: totalBytes > 0 ? Math.min(9, Math.floor((processedBytes / totalBytes) * 10)) : 0,
      detail: null,
      indeterminate: totalBytes <= 0,
      totalBytes,
      processedBytes
    })
  }

  report(true)

  for (const entry of files) {
    const relativePath = normalizeName(entry.path)
    const destination = safeJoin(destinationRoot, relativePath)
    mkdirSync(dirname(destination), { recursive: true })

    const counter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        processedBytes += chunk.length
        report()
        callback(null, chunk)
      }
    })

    await pipeline(entry.stream(), counter, createWriteStream(destination))
  }

  if (totalBytes > 0) processedBytes = Math.max(processedBytes, totalBytes)
  report(true)
}

function listRelativeFiles(root: string): string[] {
  const files: string[] = []

  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full)
      } else if (entry.isFile()) {
        files.push(relative(root, full).split(sep).join('/'))
      }
    }
  }

  walk(root)
  return files
}

/**
 * РќРµРєРѕС‚РѕСЂС‹Рµ Р°СЂС…РёРІС‹ СѓРїР°РєРѕРІС‹РІР°СЋС‚ СЃРѕРґРµСЂР¶РёРјРѕРµ РІ РµРґРёРЅСЃС‚РІРµРЅРЅСѓСЋ РєРѕСЂРЅРµРІСѓСЋ РїР°РїРєСѓ.
 * РќР°С…РѕРґРёРј РµС‘, С‡С‚РѕР±С‹ РґР°Р»СЊС€Рµ СЂР°Р±РѕС‚Р°С‚СЊ СЃ РѕС‚РЅРѕСЃРёС‚РµР»СЊРЅС‹РјРё РїСѓС‚СЏРјРё.
 */
function detectLayout(paths: string[]): { prefix: string; rel: string[] } {
  const filtered = paths.filter((path) => !isJunk(path))
  const firstSegments = new Set<string>()
  let hasRootFile = false

  for (const path of filtered) {
    const index = path.indexOf('/')
    if (index === -1) {
      hasRootFile = true
    } else {
      firstSegments.add(path.slice(0, index))
    }
  }

  if (!hasRootFile && firstSegments.size === 1) {
    const dir = [...firstSegments][0]
    // Если единственная корневая папка — это папка контента (mods/config/...),
    // оставляем её как часть пути, чтобы copyTree создал instance/mods/... .
    if (contentDirNames.has(dir.toLowerCase())) {
      return { prefix: '', rel: filtered }
    }
    const prefix = `${dir}/`
    return {
      prefix,
      rel: filtered
        .filter((path) => path.startsWith(prefix))
        .map((path) => path.slice(prefix.length))
    }
  }

  return { prefix: '', rel: filtered }
}

function detectFormat(rel: string[], prefix = ''): ImportFormat {
  if (prefix === '.minecraft/') return 'minecraft'
  if (rel.includes('modrinth.index.json')) return 'modrinth'
  if (rel.some((path) => path === '.minecraft' || path.startsWith('.minecraft/'))) {
    return 'minecraft'
  }
  if (rel.includes('manifest.json')) return 'curseforge'
  return 'archive'
}

function parseLoaderId(id: string): { loader: ModLoader | null; version: string | null } {
  const value = id.trim()
  const dash = value.indexOf('-')
  const prefix = (dash === -1 ? value : value.slice(0, dash)).toLowerCase()
  const version = dash === -1 ? null : value.slice(dash + 1)

  switch (prefix) {
    case 'forge':
      return { loader: 'Forge', version }
    case 'fabric':
      return { loader: 'Fabric', version }
    case 'neoforge':
      return { loader: 'NeoForge', version }
    case 'quilt':
      return { loader: 'Quilt', version }
    default:
      return { loader: null, version: null }
  }
}

function readMetaFromManifest(contentRoot: string): ImportMeta {
  const meta: ImportMeta = {
    name: null,
    version: null,
    loader: null,
    loaderVersion: null
  }

  try {
    const raw = JSON.parse(readFileSync(join(contentRoot, 'manifest.json'), 'utf8')) as {
      name?: unknown
      minecraft?: {
        version?: unknown
        modLoaders?: Array<{ id?: unknown; primary?: unknown }>
      }
    }

    if (typeof raw.name === 'string' && raw.name.trim()) meta.name = raw.name.trim()
    if (raw.minecraft && typeof raw.minecraft.version === 'string') {
      meta.version = raw.minecraft.version
    }

    const loaders = Array.isArray(raw.minecraft?.modLoaders) ? raw.minecraft.modLoaders : []
    const chosen =
      loaders.find((item) => item?.primary === true) ?? loaders.find((item) => item?.id)
    if (chosen && typeof chosen.id === 'string') {
      const parsed = parseLoaderId(chosen.id)
      meta.loader = parsed.loader
      meta.loaderVersion = parsed.version
    }
  } catch {
    // РџРѕРІСЂРµР¶РґС‘РЅРЅС‹Р№ manifest.json РЅРµ РґРѕР»Р¶РµРЅ Р»РѕРјР°С‚СЊ РёРјРїРѕСЂС‚.
  }

  return meta
}

function readMetaFromIndex(contentRoot: string): ImportMeta {
  const meta: ImportMeta = {
    name: null,
    version: null,
    loader: null,
    loaderVersion: null
  }

  try {
    const index = JSON.parse(
      readFileSync(join(contentRoot, 'modrinth.index.json'), 'utf8')
    ) as ModpackIndex
    const deps = index.dependencies ?? {}

    if (typeof index.name === 'string' && index.name.trim()) meta.name = index.name.trim()
    meta.version = deps.minecraft ?? index.game ?? null

    const loaderKey = Object.keys(deps).find((key) => key in loaderKeys)
    if (loaderKey) {
      meta.loader = loaderKeys[loaderKey]
      meta.loaderVersion = deps[loaderKey] ?? null
    }
  } catch {
    // РџРѕРІСЂРµР¶РґС‘РЅРЅС‹Р№ modrinth.index.json РІС‹Р·РѕРІРµС‚ РѕС‚РґРµР»СЊРЅСѓСЋ РѕС€РёР±РєСѓ РїСЂРё РёРјРїРѕСЂС‚Рµ.
  }

  return meta
}

function readArchiveMeta(contentRoot: string, format: ImportFormat): ImportMeta {
  if (format === 'modrinth') return readMetaFromIndex(contentRoot)
  if (format === 'curseforge') return readMetaFromManifest(contentRoot)
  return { name: null, version: null, loader: null, loaderVersion: null }
}

function copyTree(src: string, destination: string, skip: Set<string> = new Set()): void {
  for (const entry of readdirSync(src, { withFileTypes: true })) {
    if (skip.has(entry.name)) continue
    const from = join(src, entry.name)
    const to = join(destination, entry.name)

    if (entry.isDirectory()) {
      mkdirSync(to, { recursive: true })
      copyTree(from, to)
    } else if (entry.isFile()) {
      mkdirSync(dirname(to), { recursive: true })
      copyFileSync(from, to)
    }
  }
}

/**
 * Рекурсивно находит все папки `mods` внутри распакованного контента.
 * Служебные каталоги (overrides и т.п.) не сканируются.
 */
function findModsDirs(root: string): string[] {
  const found: string[] = []

  const walk = (dir: string): void => {
    let entries: import('fs').Dirent[]
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      if (modsScanSkip.has(entry.name)) continue
      const full = join(dir, entry.name)
      if (entry.name.toLowerCase() === 'mods') {
        found.push(full)
      } else {
        walk(full)
      }
    }
  }

  walk(root)
  return found
}

/**
 * Если контент лежит внутри обёрточной папки (например, `Pack/mods/...`),
 * возвращает эту папку как корень, чтобы copyTree не создавал лишний уровень.
 */
function resolveContentRoot(contentRoot: string): string {
  const modsDirs = findModsDirs(contentRoot)
  if (modsDirs.length === 0) return contentRoot

  let best = contentRoot
  let bestDepth = Number.POSITIVE_INFINITY

  for (const modsDir of modsDirs) {
    const parent = dirname(modsDir)
    const rel = relative(contentRoot, parent)
    const depth = rel ? rel.split(sep).length : 0
    if (depth < bestDepth) {
      bestDepth = depth
      best = parent
    }
  }

  return best || contentRoot
}

/**
 * Гарантирует, что все файлы из вложенных папок `mods` лежат непосредственно
 * в `<instance>/mods`, без лишних вложенных каталогов.
 */
function flattenMods(buildDir: string): void {
  const destination = join(buildDir, 'mods')
  mkdirSync(destination, { recursive: true })

  const primary = resolve(destination)

  const moveFiles = (dir: string): void => {
    let entries: import('fs').Dirent[]
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }

    for (const entry of entries) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        moveFiles(full)
      } else if (entry.isFile()) {
        const target = join(destination, entry.name)
        if (resolve(full) === resolve(target)) continue
        if (existsSync(target)) rmSync(target, { force: true })
        renameSync(full, target)
      }
    }
  }

  for (const modsDir of findModsDirs(buildDir)) {
    moveFiles(modsDir)
    if (resolve(modsDir) !== primary) {
      // Переносим всё содержимое и убираем опустевшую вложенную папку mods.
      rmSync(modsDir, { recursive: true, force: true })
    }
  }
}

function logImportedMods(build: Build): void {
  const modsDir = join(build.dir, 'mods')
  mkdirSync(modsDir, { recursive: true })

  let jars: string[]
  try {
    jars = readdirSync(modsDir)
      .filter((name) => extname(name).toLowerCase() === '.jar')
      .sort((left, right) => left.localeCompare(right, 'ru'))
  } catch {
    jars = []
  }

  console.log(`[Import] Моды сохранены по пути: ${resolve(modsDir)}`)

  const sample = jars.slice(0, 5)
  if (sample.length === 0) {
    console.log('[Import] В папке mods не найдено ни одного .jar файла')
    return
  }

  console.log(`[Import] Найдено .jar файлов: ${jars.length}. Первые ${sample.length}:`)
  for (const name of sample) {
    console.log(`[Import]   - ${name}`)
  }
}

export function isNameTaken(name: string): boolean {
  const trimmed = name.trim()
  if (!trimmed) return false

  const folder = sanitizeFolderName(trimmed)
  if (existsSync(join(instancesRoot(), folder))) return true

  return loadStore().builds.some(
    (build) => build.name.trim().toLowerCase() === trimmed.toLowerCase()
  )
}

function fallbackName(archivePath: string): string {
  const ext = extname(archivePath)
  return basename(archivePath, ext).trim() || 'Imported instance'
}

export async function inspectImport(archivePath: string): Promise<ImportInspection> {
  if (!existsSync(archivePath)) {
    throw new Error(tr('main.error.importFileMissing'))
  }

  const directory = await unzipper.Open.file(archivePath)
  const entries = extractableFiles(directory.files)
  const paths = entries.map((entry) => normalizeName(entry.path))
  const archiveSize = statSync(archivePath).size
  const { prefix, rel } = detectLayout(paths)
  const format = detectFormat(rel, prefix)

  let meta: ImportMeta = { name: null, version: null, loader: null, loaderVersion: null }

  if (format === 'modrinth' || format === 'curseforge') {
    const target = format === 'modrinth' ? 'modrinth.index.json' : 'manifest.json'
    const entry = entries.find((item) => normalizeName(item.path) === `${prefix}${target}`)
    if (entry) {
      try {
        const raw = JSON.parse((await entry.buffer()).toString('utf8')) as Record<string, unknown>
        if (format === 'modrinth') {
          const deps = (raw.dependencies ?? {}) as Record<string, string>
          meta = {
            name: typeof raw.name === 'string' ? raw.name.trim() : null,
            version: deps.minecraft ?? (typeof raw.game === 'string' ? raw.game : null),
            loader: null,
            loaderVersion: null
          }
          const loaderKey = Object.keys(deps).find((key) => key in loaderKeys)
          if (loaderKey) {
            meta.loader = loaderKeys[loaderKey]
            meta.loaderVersion = deps[loaderKey] ?? null
          }
        } else {
          const minecraft = raw.minecraft as
            | { version?: unknown; modLoaders?: Array<{ id?: unknown; primary?: unknown }> }
            | undefined
          meta.name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : null
          meta.version =
            minecraft && typeof minecraft.version === 'string' ? minecraft.version : null
          const loaders = Array.isArray(minecraft?.modLoaders) ? minecraft.modLoaders : []
          const chosen =
            loaders.find((item) => item?.primary === true) ?? loaders.find((item) => item?.id)
          if (chosen && typeof chosen.id === 'string') {
            const parsed = parseLoaderId(chosen.id)
            meta.loader = parsed.loader
            meta.loaderVersion = parsed.version
          }
        }
      } catch {
        // Р‘РёС‚С‹Р№ JSON Р±СѓРґРµС‚ РѕС‚РєР»РѕРЅС‘РЅ РЅР° СЌС‚Р°РїРµ РёРјРїРѕСЂС‚Р°.
      }
    }
  }

  const suggestedName = meta.name ?? fallbackName(archivePath)

  return {
    path: archivePath,
    format,
    suggestedName,
    version: meta.version,
    loader: meta.loader,
    loaderVersion: meta.loaderVersion,
    fileCount: rel.length,
    archiveSize,
    nameTaken: isNameTaken(suggestedName)
  }
}

async function importModrinth(
  contentRoot: string,
  request: ImportBuildRequest,
  onProgress: (progress: ImportProgress) => void
): Promise<Build> {
  const index = JSON.parse(
    readFileSync(join(contentRoot, 'modrinth.index.json'), 'utf8')
  ) as ModpackIndex

  const dependencies = index.dependencies ?? {}
  const gameVersion = dependencies.minecraft ?? index.game
  if (!gameVersion) {
    throw new Error(tr('main.error.modpackVersionUnknown'))
  }

  const loaderKey = Object.keys(dependencies).find((key) => key in loaderKeys)
  const loader: ModLoader = loaderKey ? loaderKeys[loaderKey] : (request.loader ?? 'Vanilla')
  const loaderVersion = loaderKey ? dependencies[loaderKey] : (request.loaderVersion ?? null)

  const build = createBuild(
    {
      name: request.buildName,
      version: gameVersion,
      loader,
      loaderVersion
    },
    { unique: true }
  )

  const files = (index.files ?? []).filter((file) => {
    if (file.env?.client === 'unsupported') return false
    const path = normalizeName(file.path ?? '')
    return Boolean(path) && Boolean(file.downloads?.[0])
  })
  const total = files.length
  let done = 0

  console.log(`[Import] Modrinth: файлов для скачивания — ${total}`)

  for (const file of files) {
    const url = file.downloads?.[0]
    const relativePath = normalizeName(file.path ?? '')
    if (!url || !relativePath) continue

    // file.path уже содержит целевую папку внутри инстанса (mods/, resourcepacks/, ...).
    const destination = safeJoin(build.dir, relativePath)
    if (!existsSync(destination)) {
      await downloadFile(url, destination)
    }

    done += 1
    onProgress({
      stage: 'download',
      percent: total > 0 ? 12 + Math.round((done / total) * 78) : 90,
      detail: total > 0 ? `${done} / ${total}` : null,
      indeterminate: total === 0
    })
  }

  console.log(`[Import] Modrinth: скачано ${done} / ${total} файлов`)

  onProgress({ stage: 'install', percent: 92, detail: null, indeterminate: true })

  for (const folder of ['overrides', 'client-overrides']) {
    const source = join(contentRoot, folder)
    if (existsSync(source) && statSync(source).isDirectory()) {
      copyTree(source, build.dir)
    }
  }

  flattenMods(build.dir)

  return build
}

function importArchive(
  contentRoot: string,
  format: ImportFormat,
  request: ImportBuildRequest,
  onProgress: (progress: ImportProgress) => void
): Build {
  const meta = readArchiveMeta(contentRoot, format)

  const version = meta.version ?? request.version
  if (!version) {
    throw new Error(tr('main.error.modpackVersionUnknown'))
  }

  const loader: ModLoader = meta.loader ?? request.loader ?? 'Vanilla'
  const loaderVersion = meta.loaderVersion ?? request.loaderVersion ?? null

  const build = createBuild(
    {
      name: request.buildName,
      version,
      loader,
      loaderVersion
    },
    { unique: true }
  )

  onProgress({ stage: 'install', percent: 60, detail: null, indeterminate: true })

  if (format === 'minecraft') {
    const minecraftDir = join(contentRoot, '.minecraft')
    const sourceRoot =
      existsSync(minecraftDir) && statSync(minecraftDir).isDirectory() ? minecraftDir : contentRoot
    copyTree(resolveContentRoot(sourceRoot), build.dir, skipNames)
    flattenMods(build.dir)
    return build
  }

  // CurseForge-РїРѕРґРѕР±РЅС‹Рµ Р°СЂС…РёРІС‹ С…СЂР°РЅСЏС‚ РєРѕРЅС‚РµРЅС‚ РІ overrides.
  for (const folder of ['overrides', 'client-overrides']) {
    const source = join(contentRoot, folder)
    if (existsSync(source) && statSync(source).isDirectory()) {
      copyTree(source, build.dir)
    }
  }

  // РћР±С‹С‡РЅС‹Р№ zip СЃ mods/config/resourcepacks РІ РєРѕСЂРЅРµ.
  // resolveContentRoot снимает обёрточную папку, чтобы mods оказались в корне инстанса.
  copyTree(resolveContentRoot(contentRoot), build.dir, skipNames)
  flattenMods(build.dir)

  return build
}

export async function importBuild(
  request: ImportBuildRequest,
  onProgress: (progress: ImportProgress) => void
): Promise<ImportBuildResult> {
  const archivePath = request.path
  if (!archivePath || !existsSync(archivePath)) {
    throw new Error(tr('main.error.importFileMissing'))
  }

  const buildName = request.buildName.trim()
  if (!buildName) {
    throw new Error(tr('main.error.nameTaken'))
  }

  // РџСЂРѕРІРµСЂСЏРµРј РёРјСЏ РґРѕ СЂР°СЃРїР°РєРѕРІРєРё, С‡С‚РѕР±С‹ РЅРµ СЃРѕР·РґР°РІР°С‚СЊ В«РѕСЃРёСЂРѕС‚РµРІС€РёРµВ» РїР°РїРєРё.
  if (isNameTaken(buildName)) {
    throw new Error(tr('main.error.nameTaken'))
  }

  const tempDir = join(tmpdir(), `axilauncher-import-${Date.now()}`)
  let build: Build | null = null

  try {
    onProgress({ stage: 'extract', percent: 0, detail: null, indeterminate: true })
    mkdirSync(tempDir, { recursive: true })

    await extractArchive(archivePath, tempDir, onProgress)

    onProgress({ stage: 'verify', percent: 10, detail: null, indeterminate: true })

    const layout = detectLayout(listRelativeFiles(tempDir))
    const contentRoot = layout.prefix ? join(tempDir, layout.prefix) : tempDir
    const format = detectFormat(layout.rel, layout.prefix)

    build =
      format === 'modrinth'
        ? await importModrinth(contentRoot, request, onProgress)
        : importArchive(contentRoot, format, request, onProgress)

    logImportedMods(build)

    onProgress({ stage: 'done', percent: 100, detail: null, indeterminate: false })
    return { ok: true, build }
  } catch (error) {
    if (build) deleteBuild(build.id)
    throw error
  } finally {
    rmSync(tempDir, { recursive: true, force: true })
  }
}
