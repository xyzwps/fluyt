import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readAppInfo, resolveMainEntry, syncLinuxIcon, syncTaskbarIcon } from '../main/app'

const appInfo = { id: 'demo-app', name: 'Demo', version: '1.0.0' }
const pkg = { name: 'demo-app', productName: 'Demo', version: '1.0.0', main: 'main.js' }

function makeAppDir(entries: Record<string, string | Uint8Array>): string {
  const dir = mkdtempSync(join(tmpdir(), 'fluyt-app-'))
  for (const [k, v] of Object.entries(entries)) writeFileSync(join(dir, k), v)
  return dir
}

let home: string
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'fluyt-home-'))
  process.env.FLUYT_HOME = home
})
afterEach(() => {
  delete process.env.FLUYT_HOME
  rmSync(home, { recursive: true, force: true })
})

describe('app', () => {
  it('reads app info from package.json and optional fluyt.json', () => {
    const dir = makeAppDir({ 'package.json': JSON.stringify(pkg), 'fluyt.json': JSON.stringify({ platforms: ['windows'] }) })
    expect(readAppInfo(dir).app).toEqual({ ...appInfo, platforms: ['windows'] })
    const plain = makeAppDir({ 'package.json': JSON.stringify(pkg) })
    expect(readAppInfo(plain).app).toEqual(appInfo)
  })

  it('rejects an app directory without package.json', () => {
    const dir = makeAppDir({ 'fluyt.json': '{}' })
    expect(() => readAppInfo(dir)).toThrow(/no package\.json/)
  })

  it('rejects an invalid app', () => {
    const dir = makeAppDir({ 'package.json': JSON.stringify({ ...pkg, name: 'Bad' }) })
    expect(() => readAppInfo(dir)).toThrow(/cannot run/)
  })

  it('rejects an invalid fluyt.json', () => {
    const dir = makeAppDir({ 'package.json': JSON.stringify(pkg), 'fluyt.json': JSON.stringify({ platform: 'windows' }) })
    expect(() => readAppInfo(dir)).toThrow(/unknown field/)
  })

  it('rejects a missing app directory', () => {
    expect(() => readAppInfo(join(home, 'nope'))).toThrow(/app directory not found/)
  })

  it('flattens icon.ico when present and clears the flattened copy when absent', () => {
    const withIcon = makeAppDir({
      'package.json': JSON.stringify(pkg),
      'icon.ico': new Uint8Array([0, 0, 1, 0])
    })
    const flattened = join(home, 'icons', 'demo-app.ico')
    expect(syncTaskbarIcon(withIcon, appInfo)).toBe(flattened)
    expect(readFileSync(flattened)).toEqual(Buffer.from([0, 0, 1, 0]))

    const withoutIcon = makeAppDir({ 'package.json': JSON.stringify(pkg) })
    expect(syncTaskbarIcon(withoutIcon, appInfo)).toBeNull()
    expect(existsSync(flattened)).toBe(false)
  })

  it('flattens icon.png for Linux and clears the flattened copy when absent', () => {
    const withIcon = makeAppDir({
      'package.json': JSON.stringify(pkg),
      'icon.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47])
    })
    const flattened = join(home, 'icons', 'demo-app.png')
    expect(syncLinuxIcon(withIcon, appInfo)).toBe(flattened)
    expect(readFileSync(flattened)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]))

    const withoutIcon = makeAppDir({ 'package.json': JSON.stringify(pkg) })
    expect(syncLinuxIcon(withoutIcon, appInfo)).toBeNull()
    expect(existsSync(flattened)).toBe(false)
  })

  it('resolves the app main entry and refuses escapes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fluyt-app-'))
    writeFileSync(join(dir, 'main.js'), '')
    expect(resolveMainEntry(dir, { main: './main.js' })).toBe(join(dir, 'main.js'))
    expect(() => resolveMainEntry(dir, { main: '../main.js' })).toThrow(/escapes/)
    rmSync(dir, { recursive: true, force: true })
  })
})
