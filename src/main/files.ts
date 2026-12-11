import { randomUUID } from 'crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs'
import { dirname, join, resolve, sep } from 'path'
import type { Build, ContentType, CreateBuildInput, InstalledEntry } from '../shared/types'
import { tr } from './i18n'
import { loadStore, saveStore } from './store'

const USER_AGENT = 'AxiLauncher/1.0.0'

type InstallableKind = Exclude<ContentType, 'modpack'>

const kindFolders: Record<InstallableKind, string> = {
  mod: 'mods',
  shader: 'shaderpacks',
  resourcepack: 'resourcepacks'
}

export function sanitizeFolderName(name: string): string {
  const cleaned = name
    .replace(/[\p{Cc}<>:"/\\|?*]/gu, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '')
  const limited = cleaned.slice(0, 60) || 'build'
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(limited) ? `${limited}-instance` : limited
}

export function isInside(parent: string, child: string): boolean {
  const root = resolve(parent)
  const target = resolve(child)
  return target === root || target.startsWith(root + sep)
}

export function safeJoin(root: string, relativePath: string): string {
  const target = resolve(root, relativePath.replace(/^[/\\]+/, ''))
  if (!isInside(root, target)) {
    throw new Error(tr('main.error.pathOutsideBuild'))
  }
  return target
}

export function instancesRoot(): string {
  return join(loadStore().gameDir, 'instances')
}

export function createBuild(input: CreateBuildInput, options?: { unique?: boolean }): Build {
  const store = loadStore()
  const root = instancesRoot()
  mkdirSync(root, { recursive: true })

  const base = sanitizeFolderName(input.name)
  let slug = base

  if (options?.unique && existsSync(join(root, slug))) {
    throw new Error(tr('main.error.nameTaken'))
  }

  let counter = 2
  while (existsSync(join(root, slug))) {
    slug = `${base}-${counter}`
    counter += 1
  }

  const dir = join(root, slug)
  mkdirSync(join(dir, 'mods'), { recursive: true })
  mkdirSync(join(dir, 'shaderpacks'), { recursive: true })
  mkdirSync(join(dir, 'resourcepacks'), { recursive: true })
  mkdirSync(join(dir, '.axi'), { recursive: true })

  const build: Build = {
    id: randomUUID(),
    name: input.name.trim(),
    version: input.version,
    loader: input.loader,
    loaderVersion: input.loaderVersion,
    dir,
    createdAt: Date.now()
  }

  writeFileSync(join(dir, '.axi', 'build.json'), JSON.stringify(build, null, 2), 'utf8')
  store.builds.push(build)
  saveStore()
  return build
}

function removeBuildArtifacts(gameDir: string, build: Build): void {
  const sharedDir = join(gameDir, 'shared')
  const versionsDir = join(sharedDir, 'versions')
  const targets = new Set<string>()

  if (build.version) {
    targets.add(join(versionsDir, build.version))
    targets.add(join(sharedDir, 'natives', build.version))
  }

  // Профили загрузчиков, которые наследуются от этой версии Minecraft.
  if (existsSync(versionsDir)) {
    for (const entry of readdirSync(versionsDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const jsonPath = join(versionsDir, entry.name, `${entry.name}.json`)
      if (!existsSync(jsonPath)) continue
      try {
        const json = JSON.parse(readFileSync(jsonPath, 'utf8')) as { inheritsFrom?: string }
        if (json.inheritsFrom === build.version) targets.add(join(versionsDir, entry.name))
      } catch {
        // Повреждённый профиль всё равно удалится через папку версии.
      }
    }
  }

  // Скачанные установщики загрузчиков для этой версии.
  const loadersDir = join(sharedDir, 'loaders')
  if (existsSync(loadersDir)) {
    const loader = build.loader.toLowerCase()
    const loaderVersion = build.loaderVersion?.toLowerCase() ?? ''
    for (const entry of readdirSync(loadersDir, { withFileTypes: true })) {
      if (!entry.isFile()) continue
      const name = entry.name.toLowerCase()
      if (name.includes(loader) && (!loaderVersion || name.includes(loaderVersion))) {
        targets.add(join(loadersDir, entry.name))
      }
    }
  }

  for (const target of targets) {
    if (isInside(gameDir, target)) rmSync(target, { recursive: true, force: true })
  }
}

export function deleteBuild(id: string): void {
  const store = loadStore()
  const build = store.builds.find((item) => item.id === id)
  if (!build) return

  if (isInside(store.gameDir, build.dir)) {
    rmSync(build.dir, { recursive: true, force: true })
  }

  removeBuildArtifacts(store.gameDir, build)

  store.builds = store.builds.filter((item) => item.id !== id)
  saveStore()
}

function installedPath(build: Build): string {
  return join(build.dir, '.axi', 'installed.json')
}

export function getInstalled(buildId: string): InstalledEntry[] {
  const build = loadStore().builds.find((item) => item.id === buildId)
  if (!build) return []

  try {
    const entries = JSON.parse(readFileSync(installedPath(build), 'utf8')) as InstalledEntry[]
    if (!Array.isArray(entries)) return []
    return entries.filter((entry) => {
      const folder = kindFolders[entry.kind]
      if (!folder) return false
      const filePath = join(build.dir, folder, entry.filename)
      return existsSync(filePath) || existsSync(`${filePath}.disabled`)
    })
  } catch {
    return []
  }
}

export function removeInstalled(buildId: string, kind: InstallableKind, filename: string): void {
  const build = loadStore().builds.find((item) => item.id === buildId)
  if (!build) return

  const entries = getInstalled(buildId).filter(
    (item) => !(item.kind === kind && item.filename === filename)
  )

  mkdirSync(join(build.dir, '.axi'), { recursive: true })
  writeFileSync(installedPath(build), JSON.stringify(entries, null, 2), 'utf8')
}

export function recordInstalled(buildId: string, entry: InstalledEntry): void {
  const build = loadStore().builds.find((item) => item.id === buildId)
  if (!build) return

  const entries = getInstalled(buildId).filter(
    (item) => !(item.projectId === entry.projectId && item.kind === entry.kind)
  )
  entries.push(entry)

  mkdirSync(join(build.dir, '.axi'), { recursive: true })
  writeFileSync(installedPath(build), JSON.stringify(entries, null, 2), 'utf8')
}

export async function downloadFile(url: string, destination: string): Promise<void> {
  const response = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(120000)
  })
  if (!response.ok) {
    throw new Error(tr('main.error.downloadFailed', { status: response.status }))
  }

  const buffer = Buffer.from(await response.arrayBuffer())
  mkdirSync(dirname(destination), { recursive: true })
  writeFileSync(destination, buffer)
}

export function kindFolder(kind: InstallableKind): string {
  return kindFolders[kind]
}
