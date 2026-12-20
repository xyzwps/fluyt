import type { Dirent } from 'node:fs'
import { access, readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { FLUYT_CONFIG_NAME, appProblems, type AppInfo } from '@fluyt/contract'

/**
 * Store inventory reads: scan the installed app tree (`~/.fluyt/apps`) and the runtime
 * version marker.
 */

export interface BackendEnv {
  cacheDir: string
  home: string
  /** Ask the main process to start a detached helper script with a spec file; it must outlive the app */
  spawnDetached: (scriptFile: string, specFile: string) => Promise<void>
}

export interface InstalledApp {
  id: string
  name: string
  version: string
}

export interface Inventory {
  apps: InstalledApp[]
  runtimeVersion: string | null
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

/** Read + validate an installed app directory; null when it is not a runnable fluyt app */
export async function readInstalledApp(appDir: string): Promise<AppInfo | null> {
  let packageJson: unknown
  try {
    packageJson = JSON.parse(await readFile(join(appDir, 'package.json'), 'utf8'))
  } catch {
    return null
  }
  let fluytJson: unknown
  const configPath = join(appDir, FLUYT_CONFIG_NAME)
  if (await exists(configPath)) {
    try {
      fluytJson = JSON.parse(await readFile(configPath, 'utf8'))
    } catch {
      return null
    }
  }
  const check = appProblems({ packageJson, fluytJson })
  if (check.app === null || check.problems.length > 0 || check.main === null) return null
  if (!(await exists(join(appDir, ...check.main.split('/'))))) return null
  return check.app
}

export async function readInstalledRuntimeVersion(env: BackendEnv): Promise<string | null> {
  try {
    const parsed = JSON.parse(await readFile(join(env.home, 'runtime.json'), 'utf8')) as { version?: unknown }
    if (typeof parsed.version === 'string' && parsed.version.trim() !== '') return parsed.version
  } catch {
    // marker absent: runtime not detected
  }
  return null
}

export async function listInstalled(env: BackendEnv): Promise<Inventory> {
  const appsDir = join(env.home, 'apps')
  const apps: InstalledApp[] = []
  let entries: Dirent[] = []
  try {
    entries = await readdir(appsDir, { withFileTypes: true })
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const info = await readInstalledApp(join(appsDir, entry.name))
    if (info === null || info.id !== entry.name) continue
    apps.push({ id: info.id, name: info.name, version: info.version })
  }
  apps.sort((a, b) => a.name.localeCompare(b.name))
  return { apps, runtimeVersion: await readInstalledRuntimeVersion(env) }
}
