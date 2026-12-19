/**
 * Package a runnable Electron app directory into a `.fluyt` file (a zip with one root
 * folder named after the app id, so unzipping into ~/.fluyt/apps installs it directly):
 * validate it with the contract and write `<outRoot>/<id>-<version>.fluyt` atomically.
 */

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { zipSync } from 'fflate'
import { FLUYT_CONFIG_NAME, appProblems } from '@fluyt/contract'

/** Rename with retries: on Windows a file just written is briefly held by Defender or the indexer */
export function renameWithRetry(from, to, attempts = 3) {
  for (let i = 0; i < attempts; i += 1) {
    try {
      renameSync(from, to)
      return
    } catch (e) {
      if (i === attempts - 1 || !['EPERM', 'EACCES'].includes(e?.code)) throw e
      sleepSync(120 * (i + 1))
    }
  }
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

function readJsonFile(file, label) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    throw new Error(`${label} failed to parse (${file}): ${e instanceof Error ? e.message : String(e)}`)
  }
}

function shouldSkip(absPath, skip) {
  for (const s of skip) {
    const r = relative(s, absPath)
    if (r === '' || (!r.startsWith('..') && !r.startsWith(sep))) return true
  }
  return false
}

function collectFiles(source, skip) {
  const out = []
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name)
      if (shouldSkip(p, skip)) continue
      if (statSync(p).isDirectory()) {
        walk(p)
        continue
      }
      out.push({ rel: relative(source, p).split(sep).join('/'), abs: p })
    }
  }
  walk(source)
  return out
}

/** File entries relative to source with forward slashes, honoring the skip set */
export function collectEntries(source, skip = []) {
  return collectFiles(resolve(source), skip.map((s) => resolve(source, s))).map((f) => f.rel)
}

/**
 * Package one built app directory into `<outRoot>/<id>-<version>.fluyt`.
 * `skipNames` are top-level entries of `builtDir` that belong to the project but not to
 * the installed app (e.g. node_modules when the app has no runtime dependencies).
 */
export function packageApp({ builtDir = '.', outRoot = 'dist-apps', skipNames = [] } = {}) {
  const source = resolve(builtDir)
  if (!existsSync(source) || !statSync(source).isDirectory()) {
    throw new Error(`app directory does not exist: ${source}`)
  }
  const pkgFile = join(source, 'package.json')
  if (!existsSync(pkgFile)) {
    throw new Error(
      `no package.json in ${source}: package a runnable Electron app directory (the one electron <dir> launches)`
    )
  }
  const packageJson = readJsonFile(pkgFile, 'package.json')

  const fluytFile = join(source, FLUYT_CONFIG_NAME)
  const fluytJson = existsSync(fluytFile) ? readJsonFile(fluytFile, FLUYT_CONFIG_NAME) : undefined

  const root = resolve(outRoot)
  const skip = [root, ...skipNames.map((n) => join(source, n))]
  const collected = collectFiles(source, skip)
  const entries = collected.map((f) => f.rel)
  const check = appProblems({ packageJson, fluytJson, entries })
  if (check.problems.length > 0) {
    throw new Error(`the app cannot be packaged:\n${check.problems.map((r) => '  · ' + r).join('\n')}`)
  }
  const app = check.app

  const files = {}
  for (const f of collected) {
    files[`${app.id}/${f.rel}`] = new Uint8Array(readFileSync(f.abs))
  }
  const bytes = zipSync(files, { level: 6 })

  mkdirSync(root, { recursive: true })
  const fileName = `${app.id}-${app.version}.fluyt`
  const target = join(root, fileName)
  const staging = join(root, `.${fileName}.tmp-${process.pid}-${Date.now()}`)
  const backup = join(root, `.${fileName}.old-${process.pid}-${Date.now()}`)
  let movedOld = false
  try {
    rmSync(staging, { force: true })
    writeFileSync(staging, bytes)
    if (existsSync(target)) {
      rmSync(backup, { force: true })
      renameWithRetry(target, backup)
      movedOld = true
    }
    renameWithRetry(staging, target)
    if (movedOld) rmSync(backup, { force: true })
  } catch (e) {
    rmSync(staging, { force: true })
    if (movedOld && !existsSync(target) && existsSync(backup)) renameWithRetry(backup, target)
    throw e
  }
  return { file: target, app }
}
