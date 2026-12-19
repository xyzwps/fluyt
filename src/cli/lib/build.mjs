/**
 * The build command of `@fluyt/cli`: build a fluyt React app source directory
 * (main.tsx + main.ts + optional backend.ts, using `@fluyt/app-kit`) into a runnable
 * Electron app directory at `<app-dir>/dist`, then package it as `<out>/<id>-<version>.fluyt`.
 *
 * A plain Electron app directory (no main.tsx, e.g. fluyt-hello) is validated and
 * packaged directly — no framework build.
 */

import { existsSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { build as viteBuild } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { packageApp } from './package.mjs'
import { bundleNodeEntries, cspPlugin, nodeEntryPoints, readJson, writeDistApp } from './app-project.mjs'

export async function buildApp({ appDir = '.', outRoot = 'dist-apps' } = {}) {
  const source = resolve(appDir)
  if (!existsSync(source) || !statSync(source).isDirectory()) {
    throw new Error(`app directory does not exist: ${source}`)
  }
  const pkgFile = join(source, 'package.json')
  if (!existsSync(pkgFile)) throw new Error(`no package.json in ${source}`)
  const srcPkg = readJson(pkgFile, 'package.json')

  if (!existsSync(join(source, 'main.tsx'))) {
    const runtimeDeps = { ...srcPkg.dependencies, ...srcPkg.optionalDependencies }
    const skipNames = ['.git', ...(Object.keys(runtimeDeps).length === 0 ? ['node_modules'] : [])]
    const packaged = packageApp({ builtDir: source, outRoot, skipNames })
    return { ...packaged, builtDir: source }
  }

  const built = join(source, 'dist')
  rmSync(built, { recursive: true, force: true })
  mkdirSync(built, { recursive: true })

  await viteBuild({
    configFile: false,
    root: source,
    base: './',
    logLevel: 'warn',
    resolve: { dedupe: ['react', 'react-dom', 'react/jsx-runtime'] },
    plugins: [react(), tailwindcss(), cspPlugin()],
    build: {
      outDir: built,
      emptyOutDir: false,
      sourcemap: false,
      modulePreload: { polyfill: false }
    }
  })

  await bundleNodeEntries(nodeEntryPoints(source), built)
  writeDistApp(source, srcPkg, built)

  const packaged = packageApp({ builtDir: built, outRoot })
  return { ...packaged, builtDir: built }
}
