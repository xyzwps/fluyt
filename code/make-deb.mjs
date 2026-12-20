#!/usr/bin/env node
/**
 * Assemble the Linux runtime .deb from electron-builder's unpacked runtime and the
 * built Fluyt Store payload:
 *
 *   node code/make-deb.mjs [--unpacked <dir>] [--store <dir>] [--icon <png>]
 *                          [--out <dir>] [--version <semver>]
 *
 * Layout:
 *   /opt/fluyt/                         Electron runtime (resources/app.asar only)
 *   /usr/bin/fluyt-runtime -> /opt/fluyt/fluyt-runtime
 *   /usr/bin/fluyt-store                per-user launcher and Store seed sync wrapper
 *   /usr/share/fluyt/fluyt-store/       Store seed bundled with this runtime version
 *   /usr/share/fluyt/fluyt-store.seed   seed content stamp (changes on every package rebuild)
 *   /usr/share/applications/fluyt-fluyt-store.desktop
 *   /usr/share/icons/hicolor/256x256/apps/fluyt-runtime.png
 *
 * The package is built with dpkg-deb directly so the install paths are exact and no fpm
 * download is needed. Seeding happens in the per-user wrapper (system packages cannot write
 * into each user's home): on the first launch after each package install/upgrade the stamp
 * changes and the wrapper replaces ~/.fluyt/apps/fluyt-store with the bundled seed (data
 * under ~/.fluyt/data/fluyt-store is kept); launches with an unchanged stamp keep the
 * installed Store, including versions self-updated in place.
 */

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { debFileName, debianVersion } from './runtime-artifact.mjs'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const linuxBuild = join(repo, 'src', 'runtime', 'build', 'linux')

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

function dirSize(dir) {
  let total = 0
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) total += dirSize(full)
    else total += lstatSync(full).size
  }
  return total
}

function treeDigest(dir) {
  const hash = createHash('sha256')
  const walk = (current) => {
    const entries = readdirSync(current, { withFileTypes: true }).sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0
    )
    for (const entry of entries) {
      const full = join(current, entry.name)
      const rel = relative(dir, full).replace(/\\/g, '/')
      if (entry.isDirectory()) {
        hash.update(`d ${rel}\0`)
        walk(full)
      } else {
        hash.update(`f ${rel}\0`)
        hash.update(readFileSync(full))
        hash.update('\0')
      }
    }
  }
  walk(dir)
  return hash.digest('hex')
}

const flags = parseArgs(process.argv.slice(2))
const runtimePkg = JSON.parse(readFileSync(join(repo, 'src', 'runtime', 'package.json'), 'utf8'))
const version = flags.version ?? runtimePkg.version
const unpacked = resolve(flags.unpacked ?? join(repo, 'release', 'linux-unpacked'))
const storeDir = resolve(flags.store ?? join(repo, 'src', 'apps', 'fluyt-store', 'dist'))
const iconFile = resolve(flags.icon ?? join(repo, 'src', 'runtime', 'assets', 'icon.png'))
const outDir = resolve(flags.out ?? join(repo, 'release'))

if (!existsSync(unpacked)) fail(`unpacked runtime directory not found: ${unpacked} (run electron-builder --linux dir first)`)
if (!existsSync(join(unpacked, 'fluyt-runtime'))) fail(`unpacked runtime lacks fluyt-runtime: ${unpacked}`)
const resourcesDir = join(unpacked, 'resources')
if (!existsSync(join(resourcesDir, 'app.asar'))) fail(`unpacked runtime lacks resources/app.asar: ${unpacked}`)
const extraResources = existsSync(resourcesDir)
  ? readdirSync(resourcesDir).filter((name) => name !== 'app.asar')
  : []
if (extraResources.length > 0) fail(`runtime resources must not carry anything beyond app.asar: ${extraResources.join(', ')}`)
if (existsSync(join(unpacked, 'fluyt-store'))) fail('unpacked runtime must not carry fluyt-store; the Store seed belongs under /usr/share/fluyt')
if (existsSync(join(unpacked, 'install.sh'))) fail('unpacked runtime must not carry install.sh; the system package is a .deb')

const storePkgFile = join(storeDir, 'package.json')
if (!existsSync(storePkgFile)) {
  fail(`built Fluyt Store payload not found: ${storeDir} (run just build-store first)`)
}
let storePkg
try {
  storePkg = JSON.parse(readFileSync(storePkgFile, 'utf8'))
} catch (e) {
  fail(`Fluyt Store package.json is not valid JSON (${storePkgFile}): ${e instanceof Error ? e.message : String(e)}`)
}
if (storePkg.name !== 'fluyt-store') fail(`built Store payload has package name "${storePkg.name}", expected "fluyt-store"`)
if (!existsSync(iconFile)) fail(`runtime icon not found: ${iconFile}`)

for (const name of ['fluyt-store.sh', 'fluyt-fluyt-store.desktop', 'postinst', 'postrm']) {
  if (!existsSync(join(linuxBuild, name))) fail(`missing Linux package asset: ${join(linuxBuild, name)}`)
}

const root = mkdtempSync(join(tmpdir(), 'fluyt-deb-'))
try {
  const optDir = join(root, 'opt', 'fluyt')
  mkdirSync(dirname(optDir), { recursive: true })
  cpSync(unpacked, optDir, { recursive: true, dereference: true })
  chmodSync(join(optDir, 'fluyt-runtime'), 0o755)
  if (existsSync(join(optDir, 'chrome-sandbox'))) chmodSync(join(optDir, 'chrome-sandbox'), 0o755)

  mkdirSync(join(root, 'usr', 'bin'), { recursive: true })
  symlinkSync('/opt/fluyt/fluyt-runtime', join(root, 'usr', 'bin', 'fluyt-runtime'))
  copyFileSync(join(linuxBuild, 'fluyt-store.sh'), join(root, 'usr', 'bin', 'fluyt-store'))
  chmodSync(join(root, 'usr', 'bin', 'fluyt-store'), 0o755)

  const seedDir = join(root, 'usr', 'share', 'fluyt', 'fluyt-store')
  mkdirSync(dirname(seedDir), { recursive: true })
  cpSync(storeDir, seedDir, { recursive: true, dereference: true })
  writeFileSync(join(root, 'usr', 'share', 'fluyt', 'fluyt-store.seed'), `${treeDigest(storeDir)}\n`, 'utf8')

  const applicationsDir = join(root, 'usr', 'share', 'applications')
  mkdirSync(applicationsDir, { recursive: true })
  copyFileSync(
    join(linuxBuild, 'fluyt-fluyt-store.desktop'),
    join(applicationsDir, 'fluyt-fluyt-store.desktop')
  )

  const iconDir = join(root, 'usr', 'share', 'icons', 'hicolor', '256x256', 'apps')
  mkdirSync(iconDir, { recursive: true })
  copyFileSync(iconFile, join(iconDir, 'fluyt-runtime.png'))

  const controlDir = join(root, 'DEBIAN')
  mkdirSync(controlDir, { recursive: true })
  const installedBytes = dirSize(join(root, 'opt')) + dirSize(join(root, 'usr'))
  const control = `Package: fluyt-runtime
Version: ${debianVersion(version)}
Section: utils
Priority: optional
Architecture: amd64
Depends: libgtk-3-0, libnotify4, libnss3, libxss1, libxtst6, xdg-utils, libatspi2.0-0, libuuid1, libsecret-1-0
Recommends: pkexec
Installed-Size: ${Math.ceil(installedBytes / 1024)}
Maintainer: xyzwps <xyzwps@users.noreply.github.com>
Homepage: https://github.com/xyzwps/fluyt
Description: shared Electron runtime for fluyt apps
 Fluyt Runtime is a shared Electron runtime that launches standard Electron
 apps from their installed directories. Per-user apps and data live under
 ~/.fluyt.
`
  writeFileSync(join(controlDir, 'control'), control, 'utf8')
  for (const script of ['postinst', 'postrm']) {
    copyFileSync(join(linuxBuild, script), join(controlDir, script))
    chmodSync(join(controlDir, script), 0o755)
  }

  mkdirSync(outDir, { recursive: true })
  const outFile = join(outDir, debFileName(version))
  rmSync(outFile, { force: true })
  const result = spawnSync('dpkg-deb', ['--root-owner-group', '--build', root, outFile], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024
  })
  if (result.error) fail(`cannot run dpkg-deb: ${result.error.message}`)
  if (result.status !== 0) {
    fail(`dpkg-deb failed: ${(result.stderr || result.stdout || '').trim()}`)
  }
  console.log(`✓ Debian package ${outFile}`)
} finally {
  rmSync(root, { recursive: true, force: true })
}
