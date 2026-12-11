import AdmZip from 'adm-zip'
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'fs'
import { dirname, join } from 'path'
import { safeJoin } from './files'
import { downloadFile } from './download'
import { tr } from './i18n'

export type JavaProgressFn = (ratio: number, detail: string, indeterminate?: boolean) => void

const ADOPTIUM_BASE = 'https://api.adoptium.net/v3/binary/latest'

function normalizeJava(major: number): number {
  if (major <= 8) return 8
  if (major === 9 || major === 10) return 11
  if (major >= 15 && major <= 16) return 17
  return major
}

function parseRelease(version: string): { major: number; minor: number; patch: number } | null {
  const match = /^(\d+)\.(\d+)(?:\.(\d+))?/.exec(version)
  if (!match) return null
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3] ?? 0)
  }
}

export function requiredJavaMajor(
  minecraftVersion: string,
  declared?: { majorVersion?: number }
): number {
  if (typeof declared?.majorVersion === 'number' && declared.majorVersion > 0) {
    return normalizeJava(declared.majorVersion)
  }

  const release = parseRelease(minecraftVersion)
  if (!release) return 21
  if (release.major > 1) return 21
  if (release.minor > 20 || (release.minor === 20 && release.patch >= 5)) return 21
  if (release.minor >= 17) return 17
  return 8
}

export function runtimeDirectory(gameDir: string, major: number): string {
  return join(gameDir, 'runtimes', `java-${major}`)
}

export function javaExecutable(runtimeDir: string): string | null {
  const bin = join(runtimeDir, 'bin')
  for (const name of ['java.exe', 'javaw.exe', 'java']) {
    const candidate = join(bin, name)
    if (existsSync(candidate)) return candidate
  }
  return null
}

export function isJavaInstalled(gameDir: string, major: number): boolean {
  const runtimeDir = runtimeDirectory(gameDir, major)
  return existsSync(join(runtimeDir, 'bin', 'javaw.exe')) || javaExecutable(runtimeDir) !== null
}

function formatMegabytes(bytes: number): string {
  const value = bytes ? (bytes / (1024 * 1024)).toFixed(1) : '0'
  return tr('size.mb', { size: value })
}

function extractArchive(archivePath: string, targetDir: string): void {
  const zip = new AdmZip(archivePath)
  for (const entry of zip.getEntries()) {
    if (entry.isDirectory) continue
    const destination = safeJoin(targetDir, entry.entryName)
    mkdirSync(dirname(destination), { recursive: true })
    writeFileSync(destination, entry.getData())
  }
}

function locateRuntimeRoot(extractDir: string): string {
  const entries = readdirSync(extractDir, { withFileTypes: true })
  if (entries.length === 1 && entries[0].isDirectory()) {
    const nested = join(extractDir, entries[0].name)
    if (existsSync(join(nested, 'bin'))) return nested
  }
  return extractDir
}

export async function ensureJava(
  major: number,
  gameDir: string,
  signal: AbortSignal,
  onProgress: JavaProgressFn
): Promise<string> {
  const runtimeDir = runtimeDirectory(gameDir, major)
  const installed = javaExecutable(runtimeDir)
  if (existsSync(join(runtimeDir, 'bin', 'javaw.exe')) && installed) {
    onProgress(1, tr('main.java.found', { major }))
    return installed
  }

  const runtimesRoot = join(gameDir, 'runtimes')
  mkdirSync(runtimesRoot, { recursive: true })
  const archivePath = join(runtimesRoot, `java-${major}.zip`)
  rmSync(archivePath, { force: true })

  const url = `${ADOPTIUM_BASE}/${major}/ga/windows/x64/jre/hotspot/normal/eclipse`
  onProgress(0.02, tr('main.java.downloading', { major }), true)

  try {
    await downloadFile(url, archivePath, {
      signal,
      onProgress: (received, total) => {
        if (total > 0) {
          const ratio = Math.min(0.9, (received / total) * 0.9)
          onProgress(
            ratio,
            tr('main.java.progress', {
              major,
              done: formatMegabytes(received),
              total: formatMegabytes(total)
            })
          )
        } else {
          onProgress(
            0.4,
            tr('main.java.progress', {
              major,
              done: formatMegabytes(received),
              total: formatMegabytes(received)
            }),
            true
          )
        }
      }
    })

    if (!existsSync(archivePath) || statSync(archivePath).size < 1024) {
      throw new Error(tr('main.java.archiveInvalid'))
    }

    onProgress(0.92, tr('main.java.extracting'))
    const extractDir = join(runtimesRoot, `.extract-java-${major}-${Date.now()}`)
    rmSync(extractDir, { recursive: true, force: true })
    mkdirSync(extractDir, { recursive: true })

    try {
      extractArchive(archivePath, extractDir)
      const source = locateRuntimeRoot(extractDir)
      rmSync(runtimeDir, { recursive: true, force: true })
      try {
        renameSync(source, runtimeDir)
      } catch {
        cpSync(source, runtimeDir, { recursive: true })
      }
    } finally {
      rmSync(extractDir, { recursive: true, force: true })
    }

    const executable = javaExecutable(runtimeDir)
    if (!executable || !existsSync(join(runtimeDir, 'bin', 'javaw.exe'))) {
      throw new Error(tr('main.java.noJavaw', { major }))
    }

    onProgress(1, tr('main.java.installed', { major }))
    return executable
  } catch (error) {
    rmSync(archivePath, { force: true })
    if (signal.aborted) {
      const aborted = new Error(tr('main.java.cancelled'))
      aborted.name = 'AbortError'
      throw aborted
    }
    throw error
  } finally {
    rmSync(archivePath, { force: true })
  }
}
