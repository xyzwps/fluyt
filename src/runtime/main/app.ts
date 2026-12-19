import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  FLUYT_CONFIG_NAME,
  LINUX_ICON_NAME,
  WINDOWS_ICON_NAME,
  appProblems,
  appRejected,
  isInsideAppPath,
  type AppInfo
} from '@fluyt/contract'
import { linuxIconFile, taskbarIconFile } from './paths'

export interface LoadedApp {
  app: AppInfo
  /** The app's parsed package.json (identity + main entry source) */
  packageJson: unknown
}

/** Read + validate the app directory: package.json identity plus optional fluyt.json platforms */
export function readAppInfo(appDir: string): LoadedApp {
  if (!existsSync(appDir) || !statSync(appDir).isDirectory()) {
    throw new Error(`app directory not found: ${appDir}`)
  }
  const pkgPath = join(appDir, 'package.json')
  if (!existsSync(pkgPath)) {
    throw new Error(`no package.json at the app root: ${appDir} — it is not a runnable Electron app`)
  }
  let packageJson: unknown
  try {
    packageJson = JSON.parse(readFileSync(pkgPath, 'utf8'))
  } catch (e) {
    throw new Error(`the app's package.json failed to parse: ${e instanceof Error ? e.message : String(e)}`)
  }
  const configPath = join(appDir, FLUYT_CONFIG_NAME)
  let fluytJson: unknown
  if (existsSync(configPath)) {
    try {
      fluytJson = JSON.parse(readFileSync(configPath, 'utf8'))
    } catch (e) {
      throw new Error(`${FLUYT_CONFIG_NAME} failed to parse: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  const check = appProblems({ packageJson, fluytJson })
  if (check.problems.length > 0 || check.app === null) {
    const rawName =
      typeof packageJson === 'object' && packageJson !== null && !Array.isArray(packageJson)
        ? (packageJson as { name?: unknown }).name
        : undefined
    const label = typeof rawName === 'string' && rawName !== '' ? rawName : appDir
    throw new Error(appRejected(label, check.problems))
  }
  return { app: check.app, packageJson }
}

function syncIcon(source: string, file: string): string | null {
  if (!existsSync(source) || !statSync(source).isFile()) {
    // drop a stale flattened icon from an earlier version that had one
    rmSync(file, { force: true })
    return null
  }
  mkdirSync(dirname(file), { recursive: true })
  const want = readFileSync(source)
  if (existsSync(file) && Buffer.compare(readFileSync(file), want) === 0) return file
  writeFileSync(file, want)
  return file
}

/** Flatten the app-root `icon.ico` to `icons/<id>.ico` when its bytes changed; null when the app has none */
export function syncTaskbarIcon(appDir: string, app: AppInfo): string | null {
  return syncIcon(join(appDir, WINDOWS_ICON_NAME), taskbarIconFile(app.id))
}

/** Flatten the app-root `icon.png` to `icons/<id>.png` when its bytes changed; null when the app has none */
export function syncLinuxIcon(appDir: string, app: AppInfo): string | null {
  return syncIcon(join(appDir, LINUX_ICON_NAME), linuxIconFile(app.id))
}

/** Resolve the app's `package.json` main entry; refuses escapes and missing files loudly */
export function resolveMainEntry(appDir: string, appPackageJson: unknown): string {
  if (typeof appPackageJson !== 'object' || appPackageJson === null || Array.isArray(appPackageJson)) {
    throw new Error('the app has no usable package.json')
  }
  const mainField = (appPackageJson as { main?: unknown }).main
  const raw = typeof mainField === 'string' && mainField.trim() !== '' ? mainField : 'index.js'
  const rel = raw.replace(/\\/g, '/').replace(/^\.\//, '')
  if (!isInsideAppPath(rel)) {
    throw new Error(`the app's package.json main "${raw}" escapes the app directory`)
  }
  const mainPath = join(appDir, ...rel.split('/'))
  if (!existsSync(mainPath) || !statSync(mainPath).isFile()) {
    throw new Error(`the app's package.json main "${raw}" is not in the app directory (looked for ${rel})`)
  }
  return mainPath
}
