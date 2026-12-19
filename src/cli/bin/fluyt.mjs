#!/usr/bin/env node
/**
 * `fluyt` — the fluyt build CLI.
 *
 * A fluyt app is a standard Electron app: you develop and build it with your own
 * Electron tooling, then package the runnable app directory (the one `electron <dir>`
 * launches) into a `.fluyt` file. Nothing in the app's code changes.
 *
 *   fluyt build [app-dir] [--out <dir>]       build a fluyt React app into <app-dir>/dist, then package it
 *   fluyt dev [app-dir]                       run a fluyt React app in dev mode (Vite HMR + Electron)
 */

import { buildApp } from '../lib/build.mjs'
import { devApp } from '../lib/dev.mjs'

const USAGE = `fluyt — package a standard Electron app as a .fluyt file

  fluyt build [app-dir] [--out <dir>]
      Build a fluyt React app (main.tsx + main.ts + optional backend.ts, importing
      @fluyt/app-kit) into <app-dir>/dist, a runnable Electron app directory, then
      package it as <out>/<id>-<version>.fluyt. An app directory without main.tsx is
      validated and packaged as-is. Default app-dir: current directory.
      Default out: dist-apps.

  fluyt dev [app-dir]
      Run a fluyt React app in dev mode: Vite dev server for the renderer, watched
      esbuild bundles for main/preload/backend, and Electron pointed at the dev server
      (restarts when main/preload/backend rebuild). A plain Electron app directory is
      launched directly. Default app-dir: current directory.

The app id is the app directory's package.json name; there is no id argument.
The only optional fluyt input in the app directory is fluyt.json: { "platforms": [...] }.
An icon.ico (Windows taskbar) and icon.png (Linux desktop) at the app directory root
are optional; when present they are reused as-is.`

function parseArgv(argv) {
  const [command, ...rest] = argv
  const positionals = []
  const flags = {}
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i]
    if (!arg.startsWith('--')) {
      positionals.push(arg)
      continue
    }
    const key = arg.slice(2)
    const value = rest[i + 1]
    if (value === undefined || value.startsWith('--')) throw new Error(`--${key} expects a value`)
    flags[key] = value
    i += 1
  }
  return { command, positionals, flags }
}

async function main() {
  const argv = process.argv.slice(2)
  if (argv.length === 0 || argv[0] === '--help' || argv[0] === 'help') {
    console.log(USAGE)
    return
  }
  const { command, positionals, flags } = parseArgv(argv)

  if (command === 'build') {
    if (positionals.length > 1) throw new Error('usage: fluyt build [app-dir] [--out <dir>]')
    const appDir = positionals[0] ?? '.'
    const { file, app } = await buildApp({ appDir, outRoot: flags.out ?? 'dist-apps' })
    console.log(`packaged ${app.id}@${app.version} → ${file}`)
    return
  }

  if (command === 'dev') {
    if (positionals.length > 1) throw new Error('usage: fluyt dev [app-dir]')
    await devApp({ appDir: positionals[0] ?? '.' })
    return
  }

  throw new Error(`unrecognized command: ${command} (see fluyt --help)`)
}

main().catch((e) => {
  console.error(String(e instanceof Error ? e.message : e))
  process.exitCode = 1
})
