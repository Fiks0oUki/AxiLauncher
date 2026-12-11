import type { LoaderVersion, MinecraftVersion, ModLoader } from '../shared/types'
import { fetchJson, fetchText } from './http'

interface MojangManifest {
  versions: Array<{ id: string; type: string; releaseTime: string }>
}

interface FabricLoaderEntry {
  loader?: { version?: string; stable?: boolean }
}

interface QuiltLoaderEntry {
  loader?: { version?: string }
  version?: string
}

export async function getMinecraftVersions(): Promise<MinecraftVersion[]> {
  const manifest = await fetchJson<MojangManifest>(
    'https://launchermeta.mojang.com/mc/game/version_manifest_v2.json'
  )
  return manifest.versions.map((version) => ({
    id: version.id,
    type: version.type,
    releaseTime: version.releaseTime
  }))
}

export async function getLoaderVersions(
  loader: ModLoader,
  gameVersion: string
): Promise<LoaderVersion[]> {
  switch (loader) {
    case 'Fabric':
      return fabricVersions(gameVersion)
    case 'Quilt':
      return quiltVersions(gameVersion)
    case 'Forge':
      return forgeVersions(gameVersion)
    case 'NeoForge':
      return neoForgeVersions(gameVersion)
    case 'Vanilla':
    default:
      return []
  }
}

async function fabricVersions(gameVersion: string): Promise<LoaderVersion[]> {
  const data = await fetchJson<FabricLoaderEntry[]>(
    `https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(gameVersion)}`
  )
  const stable = data.filter((entry) => entry.loader?.stable && entry.loader.version)
  const source = stable.length ? stable : data
  const versions = unique(source.map((entry) => entry.loader?.version).filter(isString))
  return versions.map((version, index) => ({ version, recommended: index === 0 }))
}

async function quiltVersions(gameVersion: string): Promise<LoaderVersion[]> {
  const data = await fetchJson<QuiltLoaderEntry[]>(
    `https://meta.quiltmc.org/v3/versions/loader/${encodeURIComponent(gameVersion)}`
  )
  const versions = unique(
    data.map((entry) => entry.loader?.version ?? entry.version).filter(isString)
  )
  const stableIndex = versions.findIndex((version) => !/-(beta|alpha|rc)/i.test(version))
  const recommendedIndex = stableIndex >= 0 ? stableIndex : 0
  return versions.map((version, index) => ({ version, recommended: index === recommendedIndex }))
}

interface ForgePromotions {
  promos?: Record<string, string>
}

async function forgeVersions(gameVersion: string): Promise<LoaderVersion[]> {
  const [metadata, promotions] = await Promise.all([
    fetchJson<Record<string, string[]>>(
      'https://files.minecraftforge.net/net/minecraftforge/forge/maven-metadata.json'
    ),
    fetchJson<ForgePromotions>(
      'https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json'
    ).catch(() => ({ promos: {} }) as ForgePromotions)
  ])

  const versions = unique([...(metadata[gameVersion] ?? [])]).sort((a, b) => compareVersions(b, a))
  const promos = promotions.promos ?? {}
  const recommended =
    promos[`${gameVersion}-recommended`] ?? promos[`${gameVersion}-latest`] ?? null
  const recommendedFull = recommended ? `${gameVersion}-${recommended}` : null

  if (!versions.length) return []
  return versions.map((version) => ({
    version,
    recommended: version === (recommendedFull ?? versions[0])
  }))
}

function neoForgePrefix(gameVersion: string): string {
  if (gameVersion.startsWith('1.')) {
    const [, minor, patch] = gameVersion.split('.')
    return `${minor}.${patch ?? '0'}.`
  }
  return `${gameVersion}.`
}

async function neoForgeVersions(gameVersion: string): Promise<LoaderVersion[]> {
  const legacy = gameVersion === '1.20.1'
  const url = legacy
    ? 'https://maven.neoforged.net/releases/net/neoforged/forge/maven-metadata.xml'
    : 'https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml'

  const xml = await fetchText(url)
  const all = [...xml.matchAll(/<version>([^<]+)<\/version>/g)].map((match) => match[1])
  const prefix = legacy ? '1.20.1-' : neoForgePrefix(gameVersion)
  const versions = unique(all.filter((version) => version.startsWith(prefix))).sort((a, b) =>
    compareVersions(b, a)
  )

  if (!versions.length) return []
  const stable = versions.find((version) => !/-(beta|alpha|rc)/i.test(version))
  const recommended = stable ?? versions[0]
  return versions.map((version) => ({ version, recommended: version === recommended }))
}

function unique(values: string[]): string[] {
  return [...new Set(values)]
}

function isString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function compareVersions(a: string, b: string): number {
  const left = a
    .split('-')[0]
    .split('.')
    .map((part) => Number(part) || 0)
  const right = b
    .split('-')[0]
    .split('.')
    .map((part) => Number(part) || 0)
  const length = Math.max(left.length, right.length)
  for (let index = 0; index < length; index += 1) {
    const delta = (left[index] ?? 0) - (right[index] ?? 0)
    if (delta !== 0) return delta
  }
  return a.localeCompare(b)
}
