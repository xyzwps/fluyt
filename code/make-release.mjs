#!/usr/bin/env node
/**
 * Release payload tooling for the tap:
 *   node code/make-release.mjs runtime-entry [--exe <setup.exe>] [--deb <runtime.deb>] [--version <v>] [--repo owner/repo] [--payload <dir>]
 *   node code/make-release.mjs apps-payload  [--dist-apps <dir>] [--out <dir>] [--repo owner/repo] [--payload <dir>]
 *   node code/make-release.mjs merge-tap --tap <dir> [--payload <dir>]
 *
 * `runtime-entry` writes release/tap-payload/runtime.json from the built runtime packages;
 * `apps-payload` validates every dist-apps/*.fluyt package, copies it into release/apps/
 * (+ .sha256) and writes release/tap-payload/apps.json + icons/; `merge-tap` merges that
 * payload into a tap checkout (apps.json is a JSON array keyed by id, runtime.json is
 * overwritten, icons copied). Entry shapes are validated by @fluyt/contract before anything
 * is written.
 */

import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { strFromU8, unzipSync } from 'fflate'
import { debFileName } from './runtime-artifact.mjs'
import {
  FLUYT_CONFIG_NAME,
  TAP_APPS_FILE,
  TAP_RUNTIME_FILE,
  WINDOWS_ICON_NAME,
  appProblems,
  isInsideAppPath,
  tapAppsProblems,
  tapRuntimeProblems
} from '@fluyt/contract'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DEFAULT_GITHUB_REPO = 'xyzwps/fluyt'

const fail = (message) => {
  console.error(`✗ ${message}`)
  process.exit(1)
}

function parseArgs(argv) {
  const flags = {}
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (!arg.startsWith('--')) fail(`unexpected argument: ${arg}`)
    const key = arg.slice(2)
    const value = argv[i + 1]
    if (value === undefined || value.startsWith('--')) fail(`missing value for --${key}`)
    flags[key] = value
    i += 1
  }
  return flags
}

function readJsonFile(file, label) {
  if (!existsSync(file)) fail(`${label} not found: ${file}`)
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    fail(`${label} is not valid JSON (${file}): ${e instanceof Error ? e.message : String(e)}`)
  }
}

function parseJsonBytes(bytes, label) {
  try {
    return JSON.parse(strFromU8(bytes))
  } catch (e) {
    fail(`${label} is not valid JSON: ${e instanceof Error ? e.message : String(e)}`)
  }
}

function sha256File(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

function releaseUrl(ghRepo, tag, fileName) {
  return `https://github.com/${ghRepo}/releases/download/${tag}/${fileName}`
}

function runtimeAsset(ghRepo, version, file) {
  const fileName = file.split(/[\\/]/).pop()
  return {
    url: releaseUrl(ghRepo, `runtime-v${version}`, fileName),
    sha256: sha256File(file),
    size: statSync(file).size
  }
}

function runtimeEntry(flags) {
  const runtimePkg = readJsonFile(join(repo, 'src', 'runtime', 'package.json'), 'src/runtime/package.json')
  const version = flags.version ?? runtimePkg.version
  const ghRepo = flags.repo ?? DEFAULT_GITHUB_REPO
  const payloadDir = resolve(flags.payload ?? join(repo, 'release', 'tap-payload'))
  const payloadFile = join(payloadDir, TAP_RUNTIME_FILE)

  let existingAssets = {}
  if (existsSync(payloadFile)) {
    const existing = readJsonFile(payloadFile, payloadFile)
    if (
      existing &&
      existing.version === version &&
      existing.assets &&
      typeof existing.assets === 'object' &&
      !Array.isArray(existing.assets)
    ) {
      existingAssets = existing.assets
    }
  }

  const assets = { ...existingAssets }
  let found = false
  const windowsFile = flags.exe
    ? resolve(flags.exe)
    : flags['win-exe']
      ? resolve(flags['win-exe'])
      : join(repo, 'release', `fluyt-runtime-Setup-${version}-x64.exe`)
  if (flags.exe || flags['win-exe'] || existsSync(windowsFile)) {
    if (!existsSync(windowsFile)) fail(`runtime installer not found: ${windowsFile}`)
    assets.windows = runtimeAsset(ghRepo, version, windowsFile)
    found = true
  }
  const linuxFile = flags.deb
    ? resolve(flags.deb)
    : flags['linux-deb']
      ? resolve(flags['linux-deb'])
      : join(repo, 'release', debFileName(version))
  if (flags.deb || flags['linux-deb'] || existsSync(linuxFile)) {
    if (!existsSync(linuxFile)) fail(`runtime package not found: ${linuxFile}`)
    assets.linux = runtimeAsset(ghRepo, version, linuxFile)
    found = true
  }
  if (!found) {
    fail(
      `no runtime artifact found for version ${version} under release/ (expected fluyt-runtime-Setup-${version}-x64.exe ` +
        `or ${debFileName(version)}); run just build-runtime first`
    )
  }

  const entry = { version, assets }
  const problems = tapRuntimeProblems(entry)
  if (problems.length > 0) fail(`runtime entry is invalid:\n${problems.join('\n')}`)
  mkdirSync(payloadDir, { recursive: true })
  writeFileSync(payloadFile, JSON.stringify(entry, null, 2) + '\n', 'utf8')
  const urls = Object.entries(entry.assets)
    .map(([platform, asset]) => `${platform}=${asset.url}`)
    .join(', ')
  console.log(`✓ runtime entry ${entry.version} (${urls})`)
}

function appsPayload(flags) {
  const distRoot = resolve(flags['dist-apps'] ?? join(repo, 'dist-apps'))
  if (!existsSync(distRoot)) fail(`dist-apps not found: ${distRoot} (run just build-apps first)`)
  const outDir = resolve(flags.out ?? join(repo, 'release', 'apps'))
  const payloadDir = resolve(flags.payload ?? join(repo, 'release', 'tap-payload'))
  const payloadIcons = join(payloadDir, 'icons')
  mkdirSync(outDir, { recursive: true })
  mkdirSync(payloadDir, { recursive: true })
  rmSync(join(payloadDir, TAP_APPS_FILE), { force: true })
  rmSync(payloadIcons, { recursive: true, force: true })
  mkdirSync(payloadIcons, { recursive: true })

  const ghRepo = flags.repo ?? DEFAULT_GITHUB_REPO
  const entries = []
  for (const name of readdirSync(distRoot)) {
    if (!name.endsWith('.fluyt')) continue
    const file = join(distRoot, name)
    if (!statSync(file).isFile()) continue

    let unzipped
    try {
      unzipped = unzipSync(new Uint8Array(readFileSync(file)))
    } catch (e) {
      fail(`${file} is not a valid .fluyt zip: ${e instanceof Error ? e.message : String(e)}`)
    }
    const allKeys = Object.keys(unzipped)
    for (const entry of allKeys) {
      if (!isInsideAppPath(entry)) fail(`${file} contains an unsafe path: ${entry}`)
    }
    const entriesInZip = allKeys.filter((entry) => !entry.endsWith('/'))
    if (entriesInZip.length === 0) fail(`${file} is empty`)
    const roots = new Set(entriesInZip.map((entry) => entry.split('/')[0]))
    if (roots.size !== 1) fail(`${file} must have one app folder at the archive root`)
    const rootDir = [...roots][0]
    const relativeEntries = []
    for (const entry of entriesInZip) {
      if (!entry.startsWith(`${rootDir}/`)) {
        fail(`${file} has a file outside its app folder: ${entry}`)
      }
      relativeEntries.push(entry.slice(rootDir.length + 1))
    }
    const pkgBytes = unzipped[`${rootDir}/package.json`]
    if (!pkgBytes) fail(`${file} has no package.json inside its app folder`)
    const pkg = parseJsonBytes(pkgBytes, `${file}: package.json`)
    const configBytes = unzipped[`${rootDir}/${FLUYT_CONFIG_NAME}`]
    const fluytJson = configBytes ? parseJsonBytes(configBytes, `${file}: ${FLUYT_CONFIG_NAME}`) : undefined
    const check = appProblems({ packageJson: pkg, fluytJson, entries: relativeEntries })
    if (check.problems.length > 0 || !check.app) {
      fail(`${file} is invalid:\n${check.problems.map((p) => '  · ' + p).join('\n')}`)
    }
    const app = check.app
    if (rootDir !== app.id) {
      fail(`${file} app folder is "${rootDir}", but its package.json name is "${app.id}"`)
    }

    const expectedName = `${app.id}-${app.version}.fluyt`
    if (name !== expectedName) {
      fail(`${file} file name does not match its contents (expected ${expectedName})`)
    }
    const target = join(outDir, name)
    copyFileSync(file, target)
    const sha = sha256File(target)
    writeFileSync(`${target}.sha256`, `${sha}  ${name}\n`, 'utf8')

    let icon
    const iconBytes = unzipped[`${rootDir}/${WINDOWS_ICON_NAME}`]
    if (iconBytes) {
      icon = `icons/${app.id}.ico`
      writeFileSync(join(payloadIcons, `${app.id}.ico`), iconBytes)
    }

    entries.push({
      id: app.id,
      name: app.name,
      ...(typeof pkg.description === 'string' && pkg.description !== '' ? { description: pkg.description } : {}),
      version: app.version,
      ...(app.platforms !== undefined ? { platforms: app.platforms } : {}),
      ...(icon !== undefined ? { icon } : {}),
      url: releaseUrl(ghRepo, `app-${app.id}-v${app.version}`, name),
      sha256: sha,
      size: statSync(target).size
    })
    console.log(`✓ ${app.id} ${app.version} → ${relative(repo, target).split('\\').join('/')} (${statSync(target).size} bytes)`)
  }
  entries.sort((a, b) => a.id.localeCompare(b.id))
  if (entries.length === 0) fail(`no built .fluyt packages under ${distRoot}`)
  const problems = tapAppsProblems(entries)
  if (problems.length > 0) fail(`apps payload is invalid:\n${problems.join('\n')}`)
  writeFileSync(join(payloadDir, TAP_APPS_FILE), JSON.stringify(entries, null, 2) + '\n', 'utf8')
}

function mergeTap(flags) {
  if (!flags.tap) fail('merge-tap needs --tap <tap checkout dir>')
  const tapDir = resolve(flags.tap)
  if (!existsSync(tapDir) || !statSync(tapDir).isDirectory()) fail(`tap directory not found: ${tapDir}`)
  const payloadDir = resolve(flags.payload ?? join(repo, 'release', 'tap-payload'))

  const payloadApps = join(payloadDir, TAP_APPS_FILE)
  const incoming = existsSync(payloadApps) ? readJsonFile(payloadApps, payloadApps) : []
  const incomingProblems = tapAppsProblems(incoming)
  if (incomingProblems.length > 0) fail(`${payloadApps} is invalid:\n${incomingProblems.join('\n')}`)

  const tapAppsFile = join(tapDir, TAP_APPS_FILE)
  const existing = existsSync(tapAppsFile) ? readJsonFile(tapAppsFile, tapAppsFile) : []
  const existingProblems = tapAppsProblems(existing)
  if (existingProblems.length > 0) fail(`${tapAppsFile} is invalid:\n${existingProblems.join('\n')}`)

  const byId = new Map(existing.map((entry) => [entry.id, entry]))
  for (const entry of incoming) byId.set(entry.id, entry)
  const merged = [...byId.values()].sort((a, b) => a.id.localeCompare(b.id))
  const mergedProblems = tapAppsProblems(merged)
  if (mergedProblems.length > 0) fail(`merged apps.json is invalid:\n${mergedProblems.join('\n')}`)
  writeFileSync(tapAppsFile, JSON.stringify(merged, null, 2) + '\n', 'utf8')

  const payloadIcons = join(payloadDir, 'icons')
  if (existsSync(payloadIcons)) {
    const tapIcons = join(tapDir, 'icons')
    mkdirSync(tapIcons, { recursive: true })
    for (const name of readdirSync(payloadIcons)) {
      if (!name.endsWith('.ico')) continue
      copyFileSync(join(payloadIcons, name), join(tapIcons, name))
    }
  }

  const payloadRuntime = join(payloadDir, TAP_RUNTIME_FILE)
  if (existsSync(payloadRuntime)) {
    const runtime = readJsonFile(payloadRuntime, payloadRuntime)
    const runtimeProblems = tapRuntimeProblems(runtime)
    if (runtimeProblems.length > 0) fail(`${payloadRuntime} is invalid:\n${runtimeProblems.join('\n')}`)
    const tapRuntimeFile = join(tapDir, TAP_RUNTIME_FILE)
    let mergedRuntime = runtime
    if (existsSync(tapRuntimeFile)) {
      const current = readJsonFile(tapRuntimeFile, tapRuntimeFile)
      if (
        current &&
        current.version === runtime.version &&
        current.assets &&
        typeof current.assets === 'object' &&
        !Array.isArray(current.assets)
      ) {
        mergedRuntime = { version: runtime.version, assets: { ...current.assets, ...runtime.assets } }
        const mergedProblems = tapRuntimeProblems(mergedRuntime)
        if (mergedProblems.length > 0) fail(`merged runtime.json is invalid:\n${mergedProblems.join('\n')}`)
      }
    }
    writeFileSync(tapRuntimeFile, JSON.stringify(mergedRuntime, null, 2) + '\n', 'utf8')
    const platforms = Object.keys(mergedRuntime.assets).join(', ')
    console.log(`✓ runtime.json → ${mergedRuntime.version} (${platforms})`)
  }

  console.log(`✓ apps.json → ${merged.length} app(s) in ${tapDir}`)
}

try {
  const [command, ...rest] = process.argv.slice(2)
  const flags = parseArgs(rest)
  if (command === 'runtime-entry') runtimeEntry(flags)
  else if (command === 'apps-payload') appsPayload(flags)
  else if (command === 'merge-tap') mergeTap(flags)
  else fail('usage: make-release.mjs <runtime-entry|apps-payload|merge-tap> [flags]')
} catch (e) {
  fail(e instanceof Error ? e.message : String(e))
}
