import { describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { unzipSync } from 'fflate'
import { packageApp } from '../lib/package.mjs'

function fixture(): string {
  const dir = mkdtempSync(join(tmpdir(), 'fluyt-package-'))
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'fixture-app', version: '1.0.0', main: 'main.js' }))
  writeFileSync(join(dir, 'main.js'), 'console.log("hi")\n')
  writeFileSync(join(dir, 'icon.ico'), Buffer.from([0, 0, 1, 0]))
  return dir
}

function unzip(file: string) {
  const files = unzipSync(new Uint8Array(readFileSync(file)))
  return Object.fromEntries(Object.entries(files).map(([k, v]) => [k, Buffer.from(v).toString('utf8')]))
}

describe('packageApp', () => {
  it('writes the app directory contents under one root folder named by app id', () => {
    const appDir = fixture()
    const out = join(mkdtempSync(join(tmpdir(), 'fluyt-out-')), 'out')
    const { file, app } = packageApp({ builtDir: appDir, outRoot: out })
    expect(file).toBe(join(out, 'fixture-app-1.0.0.fluyt'))
    expect(app).toEqual({ id: 'fixture-app', name: 'fixture-app', version: '1.0.0' })
    const entries = unzip(file)
    expect(entries['fixture-app/main.js']).toBe('console.log("hi")\n')
    expect(JSON.parse(entries['fixture-app/package.json']!)).toEqual({
      name: 'fixture-app',
      version: '1.0.0',
      main: 'main.js'
    })
    expect(entries['fixture-app/icon.ico']).toBeDefined()
    expect(entries['fixture-app/fluyt.json']).toBeUndefined()
    expect(entries['main.js']).toBeUndefined()
    expect(entries['package.json']).toBeUndefined()
  })

  it('packages without icon.ico (the icon is optional)', () => {
    const appDir = fixture()
    rmSync(join(appDir, 'icon.ico'))
    const out = join(mkdtempSync(join(tmpdir(), 'fluyt-out-')), 'out')
    const { file } = packageApp({ builtDir: appDir, outRoot: out })
    expect(existsSync(file)).toBe(true)
    expect(unzip(file)['fixture-app/icon.ico']).toBeUndefined()
  })

  it('keeps the source fluyt.json as-is when present', () => {
    const appDir = fixture()
    writeFileSync(join(appDir, 'fluyt.json'), JSON.stringify({ platforms: ['windows'] }))
    const out = join(mkdtempSync(join(tmpdir(), 'fluyt-out-')), 'out')
    const { file, app } = packageApp({ builtDir: appDir, outRoot: out })
    expect(app.platforms).toEqual(['windows'])
    expect(JSON.parse(unzip(file)['fixture-app/fluyt.json']!)).toEqual({ platforms: ['windows'] })
  })

  it('skips named top-level entries such as node_modules', () => {
    const appDir = fixture()
    writeFileSync(join(appDir, 'node_modules-link.txt'), 'x')
    const out = join(mkdtempSync(join(tmpdir(), 'fluyt-out-')), 'out')
    const { file } = packageApp({ builtDir: appDir, outRoot: out, skipNames: ['node_modules-link.txt'] })
    expect(unzip(file)['fixture-app/node_modules-link.txt']).toBeUndefined()
  })

  it('refuses an invalid id from package.json name', () => {
    const appDir = fixture()
    writeFileSync(join(appDir, 'package.json'), JSON.stringify({ name: 'Bad Name', version: '1.0.0', main: 'main.js' }))
    expect(() => packageApp({ builtDir: appDir, outRoot: join(appDir, 'out') })).toThrow(/cannot be the app id/)
  })
})
