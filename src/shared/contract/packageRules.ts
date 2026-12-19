/**
 * Shape rules for a fluyt app.
 *
 * A fluyt app is a standard Electron app directory plus an optional `fluyt.json`
 * config (only `platforms`). Its identity comes from its own `package.json`:
 * id = `name`, display name = `productName` (fallback `name`), version = `version`,
 * entry = `main` (default `index.js`). The builder, the runtime and Fluyt Store call
 * the same functions here — there is one implementation of "what an app looks like".
 */

/** Optional fluyt config at the app directory root (`platforms` only) */
export const FLUYT_CONFIG_NAME = 'fluyt.json'

/** Optional multi-size Windows shell icon at the app directory root (taskbar / shortcut) */
export const WINDOWS_ICON_NAME = 'icon.ico'

/** Optional Linux desktop icon at the app directory root (512x512 PNG general practice) */
export const LINUX_ICON_NAME = 'icon.png'

/** The one and only shape of an app id; it is the app's package.json name */
export const APP_ID_PATTERN = /^[a-z][a-z0-9-]{0,31}$/

/** Running platform names in the config (UI language, not Node's win32/darwin/linux) */
export const PLATFORM_IDS = ['windows', 'macos', 'linux'] as const
export type PlatformId = (typeof PLATFORM_IDS)[number]

/** The fluyt-specific config file shape: only an optional platform list */
export interface FluytConfig {
  platforms?: PlatformId[] | null
}

/** Node's process.platform → app platform name; unrecognized values are 'unknown' */
export function platformIdOf(nodePlatform: string): PlatformId | 'unknown' {
  if (nodePlatform === 'win32') return 'windows'
  if (nodePlatform === 'darwin') return 'macos'
  if (nodePlatform === 'linux') return 'linux'
  return 'unknown'
}

/** An app's identity, derived from its package.json + optional fluyt.json */
export interface AppInfo {
  id: string
  name: string
  version: string
  platforms?: PlatformId[]
}

/** Shown when the app id (package.json name) fails the shape check */
export const badAppId = (id: string): string =>
  `package.json name "${id}" cannot be the app id: 1 to 32 characters, starting with a lowercase letter, then lowercase letters, digits and hyphens only ` +
  `(the id doubles as the installed directory name, the data directory name and the taskbar identity)`

/** The app fails the shape check: every reason listed, none swallowed */
export const appRejected = (name: string, reasons: readonly string[]): string =>
  `This app cannot run: ${name}\n${reasons.map((r) => '  · ' + r).join('\n')}`

/**
 * Is this a path inside the app directory? No leading slash, no `..` segment, none of the
 * characters that carry meaning in Windows names or URLs.
 */
export function isInsideAppPath(value: string): boolean {
  if (value === '' || value.startsWith('/') || value.startsWith('\\')) return false
  if (/[<>:"|?*%#]/.test(value)) return false
  return !value.split(/[\\/]/).includes('..')
}

/** Normalize a package.json `main` style relative path for entry lookup */
export function normalizeEntryPath(value: string): string {
  return value.replace(/\\/g, '/').replace(/^\.\//, '')
}

/** A human-readable reason when the app cannot run on the current platform, null when it can */
export function platformIssue(
  meta: Pick<AppInfo, 'name' | 'platforms'>,
  current: PlatformId | 'unknown'
): string | null {
  const wanted = meta.platforms
  if (!wanted || wanted.length === 0) return null
  if ((wanted as string[]).includes(current)) return null
  return `${meta.name} cannot run on this machine: it is only available on ${wanted.join(' / ')}; this machine is ${current}`
}

/** Shape check for an optional source fluyt.json (only `platforms` is recognized) */
export function fluytConfigProblems(config: unknown, at = FLUYT_CONFIG_NAME): string[] {
  const p = at ? `${at}: ` : ''
  if (typeof config !== 'object' || config === null || Array.isArray(config)) {
    return [`${p}must be a JSON object`]
  }
  const c = config as Record<string, unknown>
  const out: string[] = []
  const extra = Object.keys(c).filter((k) => k !== 'platforms')
  if (extra.length > 0) {
    out.push(`${p}unknown field(s): ${extra.join(', ')} (only platforms is read from fluyt.json)`)
  }
  if (c.platforms !== undefined && c.platforms !== null) {
    if (!Array.isArray(c.platforms)) {
      out.push(`${p}platforms must be an array of ${PLATFORM_IDS.join(' / ')} (or omitted / null for all platforms)`)
    } else {
      const bad = c.platforms.filter(
        (x) => typeof x !== 'string' || !(PLATFORM_IDS as readonly string[]).includes(x)
      )
      if (bad.length > 0) {
        out.push(
          `${p}platforms contains unknown entries: ${bad.map((b) => JSON.stringify(b)).join(', ')} (allowed: ${PLATFORM_IDS.join(', ')})`
        )
      }
    }
  }
  return out
}

/** Read the platform list out of an already-validated config; null/empty means all platforms */
export function configPlatforms(config: unknown): PlatformId[] | undefined {
  if (typeof config !== 'object' || config === null || Array.isArray(config)) return undefined
  const raw = (config as { platforms?: unknown }).platforms
  if (!Array.isArray(raw) || raw.length === 0) return undefined
  return raw as PlatformId[]
}

export interface AppCheckResult {
  app: AppInfo | null
  /** Normalized `main` entry path (package-relative, forward slashes) */
  main: string | null
  problems: string[]
}

/**
 * Shape check for an app directory: a runnable Electron app plus an optional fluyt.json.
 * `entries` (paths relative to the app directory, forward slashes) lets the check verify
 * the `main` entry exists.
 */
export function appProblems(input: {
  packageJson: unknown
  fluytJson?: unknown
  entries?: readonly string[]
}): AppCheckResult {
  const problems: string[] = []
  const pkg = input.packageJson
  if (typeof pkg !== 'object' || pkg === null || Array.isArray(pkg)) {
    return { app: null, main: null, problems: ['package.json must be a JSON object'] }
  }
  const p = pkg as Record<string, unknown>

  let id: string | null = null
  if (typeof p.name !== 'string' || p.name === '') {
    problems.push('package.json has no name: the app id is exactly that')
  } else if (!APP_ID_PATTERN.test(p.name)) {
    problems.push(badAppId(p.name))
  } else {
    id = p.name
  }

  const displayName =
    typeof p.productName === 'string' && p.productName.trim() !== ''
      ? p.productName
      : typeof p.name === 'string' && p.name !== ''
        ? p.name
        : null

  let version: string | null = null
  if (typeof p.version !== 'string' || p.version.trim() === '') {
    problems.push('package.json has no version')
  } else {
    version = p.version
  }

  const rawMain = typeof p.main === 'string' && p.main.trim() !== '' ? p.main : 'index.js'
  const main = normalizeEntryPath(rawMain)
  if (!isInsideAppPath(main)) {
    problems.push(`package.json main "${rawMain}" is not a path inside the app directory`)
  } else if (input.entries && !input.entries.includes(main)) {
    problems.push(`package.json main "${rawMain}" points at ${main}, which is not in the app directory`)
  }

  let platforms: PlatformId[] | undefined
  if (input.fluytJson !== undefined) {
    const configProblems = fluytConfigProblems(input.fluytJson)
    if (configProblems.length > 0) problems.push(...configProblems)
    else platforms = configPlatforms(input.fluytJson)
  }

  if (problems.length > 0 || id === null || version === null || displayName === null) {
    return { app: null, main: null, problems }
  }

  const app: AppInfo = {
    id,
    name: displayName,
    version,
    ...(platforms !== undefined ? { platforms } : {})
  }
  return { app, main, problems }
}
