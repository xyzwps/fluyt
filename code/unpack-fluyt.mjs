#!/usr/bin/env node
/**
 * Unpack a built `.fluyt` package for local runtime verification:
 *
 *   node code/unpack-fluyt.mjs <app-id> [--dist-apps <dir>] [--run-root <dir>]
 *
 * Picks the newest `<app-id>-*.fluyt` under dist-apps (default) and extracts its `<app-id>/`
 * folder into `dist-apps/.run/<app-id>` (default), refusing zip-slip paths. Used by
 * `just start` and `just shot`.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { unzipSync } from 'fflate'
import { isInsideAppPath } from '@fluyt/contract'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const fail = (message) => {
  console.error(`✗ ${message}`)
  process.exit(1)
}

function parseArgs(argv) {
  const flags = {}
  const positional = []
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (!arg.startsWith('--')) {
      positional.push(arg)
      continue
    }
    const key = arg.slice(2)
    const value = argv[i + 1]
    if (value === undefined || value.startsWith('--')) fail(`missing value for --${key}`)
    flags[key] = value
    i += 1
  }
  return { flags, positional }
}

const { flags, positional } = parseArgs(process.argv.slice(2))
const id = positional[0]
if (!id) fail('usage: node code/unpack-fluyt.mjs <app-id> [--dist-apps <dir>] [--run-root <dir>]')
const distRoot = resolve(flags['dist-apps'] ?? join(repo, 'dist-apps'))
if (!existsSync(distRoot)) fail(`dist-apps not found: ${distRoot} (run just build-apps first)`)

const candidates = readdirSync(distRoot)
  .filter((name) => name.endsWith('.fluyt') && name.startsWith(`${id}-`))
  .map((name) => join(distRoot, name))
  .filter((file) => statSync(file).isFile())
  .map((file) => ({ file, mtime: statSync(file).mtimeMs }))
  .sort((a, b) => b.mtime - a.mtime)
if (candidates.length === 0) fail(`no ${id}-*.fluyt package under ${distRoot} (run just build-apps first)`)

const source = candidates[0].file
const outRoot = resolve(flags['run-root'] ?? join(distRoot, '.run'))
const outDir = join(outRoot, id)
const unzipped = unzipSync(new Uint8Array(readFileSync(source)))
const fileEntries = Object.entries(unzipped).filter(([name]) => !name.endsWith('/'))
for (const [name] of fileEntries) {
  if (!isInsideAppPath(name)) fail(`${source} contains an unsafe path: ${name}`)
}
const roots = new Set(fileEntries.map(([name]) => name.split('/')[0]))
if (roots.size !== 1 || !roots.has(id) || fileEntries.some(([name]) => !name.startsWith(`${id}/`))) {
  fail(`${source} must contain one app folder named "${id}" at its root`)
}

rmSync(outDir, { recursive: true, force: true })
mkdirSync(outRoot, { recursive: true })
for (const [name, bytes] of fileEntries) {
  const rel = name.slice(id.length + 1)
  const target = join(outDir, ...rel.split('/'))
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, bytes)
}
console.log(`unpacked ${source} → ${outDir}`)
