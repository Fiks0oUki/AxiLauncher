import { createHash } from 'crypto'
import { createReadStream, existsSync, readdirSync, renameSync, rmSync, statSync } from 'fs'
import { basename, dirname, extname, join } from 'path'
import type {
  ApplyContentUpdateRequest,
  ContentFile,
  ContentToggleRequest,
  ContentUpdateRequest,
  ContentUpdateResult,
  DeleteContentRequest,
  InstallableKind,
  OperationResult,
  ProjectInfo
} from '../shared/types'
import { downloadFile, getInstalled, kindFolder, recordInstalled, removeInstalled } from './files'
import { fetchJson, USER_AGENT } from './http'
import { tr } from './i18n'
import { findBuild } from './store'

const DISABLED_SUFFIX = '.disabled'
const MODRINTH_API = 'https://api.modrinth.com/v2'

const allowedExtensions: Record<InstallableKind, string[]> = {
  mod: ['.jar'],
  shader: ['.zip'],
  resourcepack: ['.zip']
}

const kinds: InstallableKind[] = ['mod', 'shader', 'resourcepack']

interface RawHashFile {
  url: string
  filename: string
  primary: boolean
  hashes?: { sha512?: string }
}

interface RawVersion {
  id: string
  project_id?: string
  version_number: string
  game_versions?: string[]
  loaders?: string[]
  files?: RawHashFile[]
}

interface RawProject {
  id: string
  slug: string
  title: string
  icon_url: string | null
}

function stripDisabled(name: string): string {
  return name.toLowerCase().endsWith(DISABLED_SUFFIX)
    ? name.slice(0, name.length - DISABLED_SUFFIX.length)
    : name
}

function isDisabled(name: string): boolean {
  return name.toLowerCase().endsWith(DISABLED_SUFFIX)
}

function contentPath(buildId: string, kind: InstallableKind, filename: string): string {
  const build = findBuild(buildId)
  if (!build) throw new Error(tr('main.error.buildNotFound'))
  return join(build.dir, kindFolder(kind), basename(filename))
}

export function listContent(buildId: string): ContentFile[] {
  const build = findBuild(buildId)
  if (!build) return []

  const installed = getInstalled(buildId)
  const files: ContentFile[] = []

  for (const kind of kinds) {
    const folder = join(build.dir, kindFolder(kind))
    if (!existsSync(folder)) continue

    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      if (!entry.isFile()) continue

      const enabled = !isDisabled(entry.name)
      const base = stripDisabled(entry.name)
      if (!allowedExtensions[kind].includes(extname(base).toLowerCase())) continue

      const full = join(folder, entry.name)
      let stat
      try {
        stat = statSync(full)
      } catch {
        continue
      }

      const record = installed.find((item) => item.kind === kind && item.filename === base)

      files.push({
        filename: entry.name,
        baseName: base,
        kind,
        enabled,
        size: stat.size,
        projectId: record?.projectId ?? null,
        modifiedAt: stat.mtimeMs
      })
    }
  }

  return files.sort((left, right) => left.baseName.localeCompare(right.baseName, 'ru'))
}

export function toggleContent(request: ContentToggleRequest): OperationResult {
  const path = contentPath(request.buildId, request.kind, request.filename)
  if (!existsSync(path)) throw new Error(tr('main.error.fileNotFound'))

  const current = basename(path)
  const enabledNow = !isDisabled(current)
  if (enabledNow === request.enabled) return { ok: true, message: current }

  const nextName = request.enabled
    ? stripDisabled(current)
    : `${stripDisabled(current)}${DISABLED_SUFFIX}`
  const nextPath = join(dirname(path), nextName)

  if (existsSync(nextPath)) {
    throw new Error(tr('main.error.fileExists'))
  }

  renameSync(path, nextPath)
  return { ok: true, message: nextName }
}

export function deleteContent(request: DeleteContentRequest): OperationResult {
  const path = contentPath(request.buildId, request.kind, request.filename)
  if (!existsSync(path)) return { ok: true }

  rmSync(path, { force: true })
  removeInstalled(request.buildId, request.kind, stripDisabled(basename(path)))
  return { ok: true }
}

function sha512File(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha512')
    const stream = createReadStream(path)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('end', () => resolve(hash.digest('hex')))
    stream.on('error', reject)
  })
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'User-Agent': USER_AGENT,
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000)
  })

  if (!response.ok) {
    throw new Error(tr('main.error.modrinthStatus', { status: response.status }))
  }

  return (await response.json()) as T
}

function emptyUpdate(error: string | null): ContentUpdateResult {
  return {
    hasUpdate: false,
    currentVersion: null,
    latestVersion: null,
    url: null,
    filename: null,
    projectId: null,
    versionId: null,
    error
  }
}

function primaryFile(version: RawVersion | undefined): RawHashFile | null {
  if (!version?.files?.length) return null
  return version.files.find((file) => file.primary) ?? version.files[0]
}

export async function checkContentUpdate(
  request: ContentUpdateRequest
): Promise<ContentUpdateResult> {
  const build = findBuild(request.buildId)
  if (!build) return emptyUpdate(tr('main.error.buildNotFound'))

  const path = contentPath(request.buildId, request.kind, request.filename)
  if (!existsSync(path)) return emptyUpdate(tr('main.error.fileNotFound'))

  const hash = await sha512File(path)

  const body: Record<string, unknown> = {
    hashes: [hash],
    algorithm: 'sha512',
    game_versions: [build.version]
  }
  if (request.kind === 'mod' && build.loader !== 'Vanilla') {
    body.loaders = [build.loader.toLowerCase()]
  }

  try {
    const [latestMap, currentMap] = await Promise.all([
      postJson<Record<string, RawVersion>>(`${MODRINTH_API}/version_files/update`, body),
      postJson<Record<string, RawVersion>>(`${MODRINTH_API}/version_files`, {
        hashes: [hash],
        algorithm: 'sha512'
      })
    ])

    const latest = latestMap[hash]
    if (!latest) {
      return {
        ...emptyUpdate(null),
        currentVersion: currentMap[hash]?.version_number ?? null
      }
    }

    const file = primaryFile(latest)
    const latestHash = file?.hashes?.sha512
    const hasUpdate = Boolean(latestHash && latestHash !== hash)

    return {
      hasUpdate,
      currentVersion: currentMap[hash]?.version_number ?? null,
      latestVersion: latest.version_number,
      url: file?.url ?? null,
      filename: file?.filename ?? null,
      projectId: latest.project_id ?? null,
      versionId: latest.id,
      error: null
    }
  } catch (error) {
    return emptyUpdate(error instanceof Error ? error.message : String(error))
  }
}

export async function applyContentUpdate(
  request: ApplyContentUpdateRequest
): Promise<OperationResult> {
  const build = findBuild(request.buildId)
  if (!build) throw new Error(tr('main.error.buildNotFound'))

  let parsed: URL
  try {
    parsed = new URL(request.url)
  } catch {
    throw new Error(tr('main.error.invalidFileUrl'))
  }
  if (parsed.protocol !== 'https:') throw new Error(tr('main.error.httpsRequired'))

  const folder = join(build.dir, kindFolder(request.kind))
  const oldName = basename(request.filename)
  const newName = basename(request.newFilename)
  if (!newName) throw new Error(tr('main.error.invalidFilename'))

  const keepDisabled = isDisabled(oldName)
  const finalName = keepDisabled ? `${newName}${DISABLED_SUFFIX}` : newName
  const destination = join(folder, finalName)
  if (existsSync(destination) && finalName !== oldName) {
    rmSync(destination, { force: true })
  }

  await downloadFile(request.url, destination)

  if (finalName !== oldName) {
    const oldPath = join(folder, oldName)
    if (existsSync(oldPath)) rmSync(oldPath, { force: true })
  }

  if (request.projectId) {
    recordInstalled(build.id, {
      projectId: request.projectId,
      kind: request.kind,
      filename: stripDisabled(finalName)
    })
  }

  return { ok: true, message: finalName }
}

export async function getProjects(ids: string[]): Promise<ProjectInfo[]> {
  const unique = Array.from(new Set(ids.filter(Boolean)))
  if (!unique.length) return []

  const query = encodeURIComponent(JSON.stringify(unique))
  const data = await fetchJson<RawProject[]>(`${MODRINTH_API}/projects?ids=${query}`)

  return (data ?? []).map((project) => ({
    projectId: project.id,
    slug: project.slug,
    title: project.title,
    iconUrl: project.icon_url || null
  }))
}
