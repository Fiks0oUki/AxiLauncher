import AdmZip from 'adm-zip'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { basename, dirname, join } from 'path'
import type {
  Build,
  ContentType,
  DownloadRequest,
  InstalledEntry,
  ModpackIndex,
  ModpackInstallRequest,
  ModpackInstallResult,
  ModLoader,
  ModrinthHit,
  ModrinthSearchParams,
  OperationResult,
  ResolvedFile,
  VersionFileQuery
} from '../shared/types'
import {
  createBuild,
  deleteBuild,
  downloadFile,
  kindFolder,
  recordInstalled,
  safeJoin
} from './files'
import { fetchJson } from './http'
import { tr } from './i18n'
import { findBuild } from './store'

interface RawSearchHit {
  project_id: string
  slug: string
  title: string
  description: string
  icon_url: string | null
  project_type: string
  versions: string[]
  categories: string[]
  downloads: number
}

interface RawSearchResponse {
  hits?: RawSearchHit[]
}

interface RawVersionFile {
  url: string
  filename: string
  primary: boolean
}

interface RawVersion {
  id: string
  version_number: string
  game_versions: string[]
  loaders: string[]
  files: RawVersionFile[]
}

export async function searchProjects(params: ModrinthSearchParams): Promise<ModrinthHit[]> {
  const facets: string[][] = [[`project_type:${params.projectType}`]]

  if (params.gameVersion) {
    facets.push([`versions:${params.gameVersion}`])
  }

  const loaderProject = params.projectType === 'mod' || params.projectType === 'modpack'
  if (loaderProject && params.loader && params.loader !== 'Vanilla') {
    facets.push([`categories:${params.loader.toLowerCase()}`])
  }

  const query = new URLSearchParams({
    query: params.query ?? '',
    limit: String(params.limit ?? 12),
    offset: String(params.offset ?? 0),
    index: 'relevance',
    facets: JSON.stringify(facets)
  })

  const data = await fetchJson<RawSearchResponse>(
    `https://api.modrinth.com/v2/search?${query.toString()}`
  )

  return (data.hits ?? []).map((hit) => ({
    projectId: hit.project_id,
    slug: hit.slug,
    title: hit.title,
    description: hit.description,
    iconUrl: hit.icon_url || null,
    projectType: hit.project_type as ContentType,
    versions: hit.versions ?? [],
    categories: hit.categories ?? [],
    downloads: hit.downloads ?? 0
  }))
}

export async function resolveVersionFile(query: VersionFileQuery): Promise<ResolvedFile | null> {
  const params = new URLSearchParams()
  params.set('game_versions', JSON.stringify([query.gameVersion]))

  const loaderProject = query.projectType === 'mod' || query.projectType === 'modpack'
  if (loaderProject && query.loader && query.loader !== 'Vanilla') {
    params.set('loaders', JSON.stringify([query.loader.toLowerCase()]))
  }

  const versions = await fetchJson<RawVersion[]>(
    `https://api.modrinth.com/v2/project/${encodeURIComponent(query.projectId)}/version?${params.toString()}`
  )

  for (const version of versions) {
    const file = version.files?.find((item) => item.primary) ?? version.files?.[0]
    if (!file) continue
    return {
      versionId: version.id,
      versionNumber: version.version_number,
      url: file.url,
      filename: file.filename
    }
  }

  return null
}

export async function installContent(request: DownloadRequest): Promise<OperationResult> {
  const build = findBuild(request.buildId)
  if (!build) throw new Error(tr('main.error.buildNotFound'))

  if (request.kind === 'mod' && build.loader === 'Vanilla') {
    throw new Error(tr('modrinth.notice.modLoaderOnly'))
  }

  const filename = basename(request.filename)
  if (!filename) throw new Error(tr('main.error.invalidFilename'))

  const directory = join(build.dir, kindFolder(request.kind))
  mkdirSync(directory, { recursive: true })

  const destination = join(directory, filename)
  if (!existsSync(destination)) {
    await downloadFile(request.url, destination)
  }

  const entry: InstalledEntry = {
    projectId: request.projectId,
    kind: request.kind,
    filename
  }
  recordInstalled(build.id, entry)

  return { ok: true, message: filename }
}

const loaderKeys: Record<string, ModLoader> = {
  'fabric-loader': 'Fabric',
  forge: 'Forge',
  neoforge: 'NeoForge',
  'quilt-loader': 'Quilt'
}

export async function installModpack(
  request: ModpackInstallRequest
): Promise<ModpackInstallResult> {
  const tempDir = join(tmpdir(), 'axilauncher')
  mkdirSync(tempDir, { recursive: true })
  const archivePath = join(tempDir, `pack-${Date.now()}-${basename(request.filename)}`)

  let build: Build | null = null

  try {
    await downloadFile(request.url, archivePath)
    const zip = new AdmZip(archivePath)
    const manifestEntry = zip.getEntry('modrinth.index.json')
    if (!manifestEntry) {
      throw new Error(tr('main.error.modpackIndexMissing'))
    }

    const index = JSON.parse(manifestEntry.getData().toString('utf8')) as ModpackIndex
    const dependencies = index.dependencies ?? {}
    const gameVersion = dependencies.minecraft ?? index.game
    if (!gameVersion) {
      throw new Error(tr('main.error.modpackVersionUnknown'))
    }

    const loaderKey = Object.keys(dependencies).find((key) => key in loaderKeys)
    const loader: ModLoader = loaderKey ? loaderKeys[loaderKey] : 'Vanilla'
    const loaderVersion = loaderKey ? dependencies[loaderKey] : null

    build = createBuild({
      name: request.buildName || index.name || 'Modpack',
      version: gameVersion,
      loader,
      loaderVersion
    })

    for (const file of index.files ?? []) {
      if (file.env?.client === 'unsupported') continue
      const url = file.downloads?.[0]
      if (!url || !file.path) continue

      const destination = safeJoin(build.dir, file.path)
      if (!existsSync(destination)) {
        await downloadFile(url, destination)
      }
    }

    extractOverrides(zip, build.dir)
    return { ok: true, build }
  } catch (error) {
    if (build) deleteBuild(build.id)
    throw error
  } finally {
    rmSync(archivePath, { force: true })
  }
}

function extractOverrides(zip: AdmZip, targetDir: string): void {
  for (const prefix of ['overrides/', 'client-overrides/']) {
    for (const entry of zip.getEntries()) {
      if (entry.isDirectory || !entry.entryName.startsWith(prefix)) continue
      const relative = entry.entryName.slice(prefix.length)
      if (!relative) continue

      const destination = safeJoin(targetDir, relative)
      mkdirSync(dirname(destination), { recursive: true })
      writeFileSync(destination, entry.getData())
    }
  }
}
