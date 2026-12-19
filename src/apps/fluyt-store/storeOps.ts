import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, rm, stat } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import {
  APP_ID_PATTERN,
  FLUYT_CONFIG_NAME,
  appProblems,
  badAppId,
  compareVersions,
  platformIdOf,
  platformIssue,
  runtimeAssetFor,
  tapEntryMatchProblems,
  type AppInfo,
  type PlatformId,
  type TapAppEntry
} from '@fluyt/contract'
import { downloadVerified, extractZip } from './download'
import { loadTap, readInstalledApp, readInstalledRuntimeVersion, type BackendEnv } from './tapOps'
import * as linuxOps from './linuxOps'
import * as winOps from './windowsOps'

const STORE_APP_ID = 'fluyt-store'

function requireSupportedPlatform(): void {
  if (process.platform !== 'win32' && process.platform !== 'linux') {
    throw new Error('this feature is only supported on Windows and Linux')
  }
}

/** The shared runtime executable: the one running this app, or the system launcher on Linux */
export function runtimeBinaryPath(): string {
  const override = process.env.FLUYT_RUNTIME
  if (override && override !== '') return override
  if (process.platform === 'win32') return process.execPath
  return '/usr/bin/fluyt-runtime'
}

function runtimeMissingError(runtimeExe: string): Error {
  return process.platform === 'win32'
    ? new Error(`Fluyt Runtime is not installed (expected at ${runtimeExe})`)
    : new Error(`Fluyt Runtime is not installed at ${runtimeExe} (install the fluyt-runtime .deb)`)
}

async function installShellIntegration(
  env: BackendEnv,
  app: { id: string; name: string; version: string; appDir: string }
): Promise<void> {
  if (process.platform === 'win32') {
    await winOps.installShellIntegration(env, app, runtimeBinaryPath())
    return
  }
  await linuxOps.installShellIntegration(env, app)
}

async function removeShellIntegration(env: BackendEnv, app: { id: string; name: string }): Promise<void> {
  if (process.platform === 'win32') {
    await winOps.removeShellIntegration(env, app)
    return
  }
  await linuxOps.removeShellIntegration(env, app)
}

export interface InstallResult {
  id: string
  name: string
  version: string
  /** True when Store itself was updated and the app is about to restart */
  restarting: boolean
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

function requireId(raw: unknown): string {
  if (typeof raw !== 'string' || !APP_ID_PATTERN.test(raw)) {
    throw new Error(badAppId(typeof raw === 'string' ? raw : String(raw)))
  }
  return raw
}

/** The unpacked app directory must be a runnable fluyt app matching its tap entry when given */
async function validateUnpackedApp(appDir: string, entry?: TapAppEntry): Promise<AppInfo> {
  let packageJson: unknown
  try {
    packageJson = JSON.parse(await readFile(join(appDir, 'package.json'), 'utf8'))
  } catch (e) {
    throw new Error(`the package has no readable package.json: ${errorText(e)}`)
  }
  let fluytJson: unknown
  const configPath = join(appDir, FLUYT_CONFIG_NAME)
  if (existsSync(configPath)) {
    try {
      fluytJson = JSON.parse(await readFile(configPath, 'utf8'))
    } catch (e) {
      throw new Error(`the package's ${FLUYT_CONFIG_NAME} is not readable: ${errorText(e)}`)
    }
  }
  const check = appProblems({ packageJson, fluytJson })
  if (check.problems.length > 0 || check.app === null || check.main === null) {
    throw new Error(`the package is not a valid fluyt app:\n${check.problems.join('\n')}`)
  }
  const app = check.app
  if (entry !== undefined) {
    const mismatches = tapEntryMatchProblems(app, entry)
    if (mismatches.length > 0) {
      throw new Error(`the downloaded app does not match the tap entry:\n${mismatches.join('\n')}`)
    }
  }
  const root = resolve(appDir)
  const mainPath = resolve(root, ...check.main.split('/'))
  if (!mainPath.startsWith(root + sep)) {
    throw new Error('the app main entry escapes the app directory')
  }
  if (!existsSync(mainPath)) {
    throw new Error(`the app main entry is missing: ${check.main}`)
  }
  return app
}

async function resolvePackagedApp(
  extractRoot: string,
  entry?: TapAppEntry
): Promise<{ appDir: string; app: AppInfo }> {
  const items = await readdir(extractRoot, { withFileTypes: true })
  const folders = items.filter((item) => item.isDirectory())
  const files = items.filter((item) => !item.isDirectory())
  if (folders.length !== 1 || files.length > 0) {
    throw new Error('the .fluyt package must contain one app folder at its root')
  }
  const folderName = folders[0]!.name
  const appDir = join(extractRoot, folderName)
  const app = await validateUnpackedApp(appDir, entry)
  if (app.id !== folderName) {
    throw new Error(`the .fluyt package folder is "${folderName}", but its package.json name is "${app.id}"`)
  }
  return { appDir, app }
}

async function placeApp(env: BackendEnv, staged: string, app: AppInfo): Promise<InstallResult> {
  if (app.id === STORE_APP_ID) {
    return scheduleSelfSwap(env, staged, app)
  }

  const appsDir = join(env.home, 'apps')
  await mkdir(appsDir, { recursive: true })
  const target = join(appsDir, app.id)
  const old = join(appsDir, `.${app.id}.old-${Date.now()}`)
  if (existsSync(target)) {
    try {
      await rename(target, old)
    } catch (e) {
      throw new Error(`could not replace ${target}: close ${app.name} and try again (${errorText(e)})`)
    }
  }
  try {
    await rename(staged, target)
  } catch (e) {
    if (existsSync(old)) await rename(old, target).catch(() => undefined)
    throw new Error(`could not install ${target}: ${errorText(e)}`)
  }
  if (existsSync(old)) {
    await rm(old, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }).catch(() => undefined)
  }

  await installShellIntegration(env, {
    id: app.id,
    name: app.name,
    version: app.version,
    appDir: target
  })
  return { id: app.id, name: app.name, version: app.version, restarting: false }
}

export async function installApp(sourceRaw: unknown, idRaw: unknown, env: BackendEnv): Promise<InstallResult> {
  requireSupportedPlatform()
  const id = requireId(idRaw)
  const tap = await loadTap(sourceRaw, env)
  const entry = tap.apps.find((a) => a.id === id)
  if (!entry) throw new Error(`app "${id}" is not in the tap`)

  const current = platformIdOf(process.platform)
  if (entry.platforms !== undefined && entry.platforms.length > 0 && !entry.platforms.includes(current)) {
    throw new Error(`${entry.name} is not available for ${current}`)
  }

  const stagingRoot = join(env.home, 'staging')
  const work = join(stagingRoot, `${id}-${Date.now()}-${process.pid}`)
  await mkdir(work, { recursive: true })
  try {
    const zipFile = join(work, `${id}.fluyt`)
    await downloadVerified(entry.url, { sha256: entry.sha256, size: entry.size }, zipFile)
    const staged = join(work, 'app')
    await extractZip(zipFile, staged)
    await rm(zipFile, { force: true })
    const { appDir, app } = await resolvePackagedApp(staged, entry)
    return await placeApp(env, appDir, app)
  } finally {
    await rm(work, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }).catch(() => undefined)
  }
}

/** Install a local `.fluyt` package (dropped into Store) */
export async function installAppFromFile(filePathRaw: unknown, env: BackendEnv): Promise<InstallResult> {
  requireSupportedPlatform()
  const raw = typeof filePathRaw === 'string' ? filePathRaw.trim() : ''
  if (raw === '') throw new Error('no .fluyt package was given')
  const file = resolve(raw)
  if (!file.toLowerCase().endsWith('.fluyt')) throw new Error(`not a .fluyt package: ${file}`)
  let info
  try {
    info = await stat(file)
  } catch {
    throw new Error(`package file not found: ${file}`)
  }
  if (!info.isFile()) throw new Error(`not a file: ${file}`)

  const work = join(env.home, 'staging', `file-${Date.now()}-${process.pid}`)
  await mkdir(work, { recursive: true })
  try {
    const staged = join(work, 'app')
    await extractZip(file, staged)
    const { appDir, app } = await resolvePackagedApp(staged)
    const issue = platformIssue(app, platformIdOf(process.platform))
    if (issue) throw new Error(issue)
    return await placeApp(env, appDir, app)
  } finally {
    await rm(work, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }).catch(() => undefined)
  }
}

async function scheduleSelfSwap(env: BackendEnv, staged: string, app: AppInfo): Promise<InstallResult> {
  const target = join(env.home, 'apps', STORE_APP_ID)
  // backend.js sits at the root of its own app directory (staged install dir or dev dist/)
  const selfDir = resolve(__dirname)
  if (resolve(target) !== selfDir) {
    throw new Error('Fluyt Store can update itself only when launched from its installed app directory')
  }
  const ready = join(env.home, 'staging', `${STORE_APP_ID}-ready-${Date.now()}`)
  await mkdir(join(env.home, 'staging'), { recursive: true })
  await rename(staged, ready)
  const opts = {
    target,
    staged: ready,
    runtimeExe: runtimeBinaryPath(),
    restartDir: target
  }
  if (process.platform === 'win32') await winOps.spawnSelfSwapHelper(env, opts)
  else await linuxOps.spawnSelfSwapHelper(env, opts)
  return { id: app.id, name: app.name, version: app.version, restarting: true }
}

export async function createShortcut(idRaw: unknown, env: BackendEnv): Promise<{ id: string }> {
  requireSupportedPlatform()
  const id = requireId(idRaw)
  const dir = join(env.home, 'apps', id)
  const app = await readInstalledApp(dir)
  if (app === null) throw new Error(`${id} is not installed`)
  if (app.id !== id) throw new Error(`the installed folder "${id}" has package.json name "${app.id}"`)
  await installShellIntegration(env, {
    id: app.id,
    name: app.name,
    version: app.version,
    appDir: dir
  })
  return { id }
}

export async function uninstallApp(idRaw: unknown, env: BackendEnv): Promise<{ id: string }> {
  requireSupportedPlatform()
  const id = requireId(idRaw)
  if (id === STORE_APP_ID) throw new Error('Fluyt Store cannot uninstall itself')
  const dir = join(env.home, 'apps', id)
  const app = await readInstalledApp(dir)
  if (app === null) throw new Error(`${id} is not installed`)
  const name = app.name

  try {
    await rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
  } catch (e) {
    throw new Error(`could not remove ${dir}: close ${name} and try again (${errorText(e)})`)
  }
  await removeShellIntegration(env, { id, name })
  await rm(join(env.home, 'icons', `${id}.ico`), { force: true }).catch(() => undefined)
  await rm(join(env.home, 'icons', `${id}.png`), { force: true }).catch(() => undefined)
  return { id }
}

export async function launchApp(idRaw: unknown, env: BackendEnv): Promise<void> {
  requireSupportedPlatform()
  const id = requireId(idRaw)
  const dir = join(env.home, 'apps', id)
  if ((await readInstalledApp(dir)) === null) throw new Error(`${id} is not installed`)
  const runtimeExe = runtimeBinaryPath()
  if (!existsSync(runtimeExe)) throw runtimeMissingError(runtimeExe)
  const child = spawn(runtimeExe, [dir], { detached: true, stdio: 'ignore' })
  child.on('error', () => undefined)
  child.unref()
}

function isUnderProgramFiles(executable: string): boolean {
  const normalized = resolve(executable).toLowerCase()
  const roots = [process.env.ProgramFiles, process.env.ProgramW6432, process.env['ProgramFiles(x86)']]
    .filter((root): root is string => typeof root === 'string' && root !== '')
    .map((root) => resolve(root).toLowerCase() + sep)
  return roots.some((root) => normalized.startsWith(root))
}

export async function upgradeRuntime(sourceRaw: unknown, env: BackendEnv): Promise<{ version: string }> {
  requireSupportedPlatform()
  const runtimeExe = runtimeBinaryPath()
  if (!existsSync(runtimeExe)) throw runtimeMissingError(runtimeExe)
  const tap = await loadTap(sourceRaw, env)
  const entry = tap.runtime
  if (!entry || !entry.version) throw new Error('the tap has no runtime release (runtime.json)')

  const platform = platformIdOf(process.platform) as PlatformId
  const asset = runtimeAssetFor(entry, platform)
  if (!asset) throw new Error(`the tap has no runtime package for ${platform}`)

  const installed = await readInstalledRuntimeVersion(env)
  if (installed !== null) {
    const cmp = compareVersions(entry.version, installed)
    if (cmp !== null && cmp <= 0) throw new Error(`Fluyt Runtime is already at ${installed}`)
  }

  const staging = join(env.home, 'staging')
  await mkdir(staging, { recursive: true })
  const storeDir = join(env.home, 'apps', STORE_APP_ID)
  const hasStore = (await readInstalledApp(storeDir)) !== null

  if (process.platform === 'win32') {
    const installer = join(staging, `fluyt-runtime-Setup-${entry.version}.exe`)
    await rm(installer, { force: true }).catch(() => undefined)
    await downloadVerified(asset.url, asset, installer)
    try {
      await winOps.spawnRuntimeUpgradeHelper(env, {
        installer,
        runtimeExe,
        restartDir: hasStore ? storeDir : null,
        allUsers: isUnderProgramFiles(runtimeExe)
      })
    } catch (e) {
      await rm(installer, { force: true }).catch(() => undefined)
      throw e
    }
    return { version: entry.version }
  }

  const deb = join(staging, `fluyt-runtime-${entry.version}-amd64.deb`)
  await rm(deb, { force: true }).catch(() => undefined)
  await downloadVerified(asset.url, asset, deb)
  try {
    await linuxOps.spawnRuntimeUpgradeHelper(env, {
      deb,
      runtimeExe,
      restartDir: hasStore ? storeDir : null
    })
  } catch (e) {
    await rm(deb, { force: true }).catch(() => undefined)
    throw e
  }
  return { version: entry.version }
}
