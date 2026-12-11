import type { GameLogEntry } from '../types'

export type CrashCategory =
  'memory' | 'graphics' | 'java' | 'mod' | 'loader' | 'auth' | 'network' | 'world'

export type DiagnosisCategory = CrashCategory | 'unknown'

export type DiagnosisSeverity = 'crash' | 'error'

export interface CrashDiagnosis {
  category: DiagnosisCategory
  severity: DiagnosisSeverity
  exitCode: number | null
  matchedLine: string | null
}

interface Rule {
  category: CrashCategory
  pattern: RegExp
}

const rules: Rule[] = [
  {
    category: 'memory',
    pattern:
      /outofmemoryerror|java heap space|gc overhead limit|insufficient memory|unable to allocate memory|paging file|not enough memory/i
  },
  {
    category: 'graphics',
    pattern:
      /opengl|glfw|pixel format|lwjgl|exception_access_violation|nvoglv|ig[0-9]?icd|amdvlk|vk_error|failed to create window|graphics driver|unsupported.*resolution|fatal error.*video/i
  },
  {
    category: 'java',
    pattern:
      /unsupportedclassversionerror|java\.lang\.classformaterror|noclassdeffounderror|no class definition|java virtual machine|unrecognized vm option|could not create the java virtual machine|could not find or load main class|java\.lang\.linkageerror|java version/i
  },
  {
    category: 'mod',
    pattern:
      /mixin|fabricloader|quiltloader|modlauncher|forgemodloader|duplicatemods|modresolution|missing or unsupported mandatory dependencies|invalid fingerprint|a mod crashed|mixin apply failed|incompatible mods|mod .*(failed|caused|error)/i
  },
  {
    category: 'loader',
    pattern:
      /failed to install (fabric|forge|neoforge|quilt)|installer.*(exited|failed)|loader.*(failed|error)|failed to prepare loader|loader profile/i
  },
  {
    category: 'auth',
    pattern:
      /authentication|invalid session|invalid credentials|failed to verify username|authlib|session.*(expired|invalid)|unauthorized|\b401\b/i
  },
  {
    category: 'network',
    pattern:
      /connection refused|unknownhost|timed out|sockettimeout|network is unreachable|failed to download|connection reset|sslhandshake|no route to host|unable to connect/i
  },
  {
    category: 'world',
    pattern:
      /exception ticking|ticking entity|ticking block|world.*(corrupt|save)|failed to load (world|level|chunk)|error loading.*(world|level|chunk)|level.*exception/i
  }
]

function matchCategory(text: string): { category: CrashCategory; line: string } | null {
  if (!text.trim()) return null
  const lines = text.split(/\r?\n/)
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index]
    for (const rule of rules) {
      if (rule.pattern.test(line)) return { category: rule.category, line: line.trim() }
    }
  }
  return null
}

export function diagnose(
  logs: GameLogEntry[],
  exitCode: number | null,
  message?: string | null,
  severity: DiagnosisSeverity = exitCode !== null ? 'crash' : 'error'
): CrashDiagnosis {
  const fromMessage = matchCategory(message ?? '')
  const fromLogs = matchCategory(logs.map((entry) => entry.line).join('\n'))
  const match = fromLogs ?? fromMessage

  return {
    category: match?.category ?? 'unknown',
    severity,
    exitCode,
    matchedLine: match?.line ?? message?.trim() ?? null
  }
}
