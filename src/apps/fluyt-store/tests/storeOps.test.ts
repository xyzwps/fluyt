import { afterEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { handle } from '../backendCore'
import type { BackendEnv } from '../inventory'

vi.mock('../windowsOps', () => ({
  installShellIntegration: vi.fn(async () => undefined),
  removeShellIntegration: vi.fn(async () => undefined)
}))

vi.mock('../linuxOps', () => ({
  installShellIntegration: vi.fn(async () => undefined),
  removeShellIntegration: vi.fn(async () => undefined)
}))

const roots: string[] = []

function makeEnv(): { root: string; env: BackendEnv } {
  const root = mkdtempSync(join(tmpdir(), 'fluyt-store-'))
  roots.push(root)
  return {
    root,
    env: {
      home: join(root, 'fluyt-home'),
      cacheDir: join(root, 'cache'),
      spawnDetached: async () => undefined
    }
  }
}

function writePackage(root: string, id = 'drop-fixture', version = '1.2.3'): string {
  const pkg = { name: id, productName: 'Drop Fixture', version, main: 'index.js' }
  const zip = zipSync({
    [`${id}/package.json`]: strToU8(JSON.stringify(pkg)),
    [`${id}/index.js`]: strToU8('module.exports = {}\n')
  })
  const file = join(root, `${id}-${version}.fluyt`)
  writeFileSync(file, Buffer.from(zip))
  return file
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('Fluyt Store backend', () => {
  it('installs a dropped .fluyt package and lists it in the inventory', async () => {
    const { root, env } = makeEnv()
    const file = writePackage(root)

    const result = await handle('app:installFile', { path: file }, env)
    expect(result).toEqual({
      id: 'drop-fixture',
      name: 'Drop Fixture',
      version: '1.2.3',
      restarting: false
    })

    const installedPkg = join(env.home, 'apps', 'drop-fixture', 'package.json')
    expect(existsSync(installedPkg)).toBe(true)
    expect(JSON.parse(readFileSync(installedPkg, 'utf8'))).toMatchObject({ name: 'drop-fixture', version: '1.2.3' })
    expect(existsSync(join(env.home, 'staging'))).toBe(true)
    expect(readdirSync(join(env.home, 'staging'))).toEqual([])

    const inventory = await handle('inventory:list', undefined, env)
    expect(inventory).toMatchObject({
      apps: [{ id: 'drop-fixture', name: 'Drop Fixture', version: '1.2.3' }]
    })
  })
})
