import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const makeDeb = fileURLToPath(new URL('../../../code/make-deb.mjs', import.meta.url))
const hasDpkgDeb = spawnSync('dpkg-deb', ['--version'], { stdio: 'ignore' }).status === 0
const itLinux = process.platform === 'linux' && hasDpkgDeb ? it : it.skip

function writeExecutable(file: string, text: string): void {
  writeFileSync(file, text, 'utf8')
  chmodSync(file, 0o755)
}

function makeFixture(work: string): { unpacked: string; store: string; icon: string; out: string } {
  const unpacked = join(work, 'linux-unpacked')
  mkdirSync(join(unpacked, 'resources'), { recursive: true })
  writeExecutable(join(unpacked, 'fluyt-runtime'), '#!/bin/sh\nexit 0\n')
  writeExecutable(join(unpacked, 'chrome-sandbox'), '')
  writeFileSync(join(unpacked, 'resources', 'app.asar'), 'runtime')

  const store = join(work, 'store')
  mkdirSync(store, { recursive: true })
  writeFileSync(
    join(store, 'package.json'),
    JSON.stringify({ name: 'fluyt-store', productName: 'Fluyt Store', version: '0.1.0', main: 'main.js' })
  )
  writeFileSync(join(store, 'main.js'), '')

  const icon = join(work, 'icon.png')
  writeFileSync(icon, 'icon')
  return { unpacked, store, icon, out: join(work, 'out') }
}

describe('Linux runtime .deb', () => {
  itLinux('builds the system package and replaces Store when the seed changes', () => {
    const work = mkdtempSync(join(tmpdir(), 'fluyt-deb-package-'))
    try {
      const { unpacked, store, icon, out } = makeFixture(work)
      const build = spawnSync(
        process.execPath,
        [
          makeDeb,
          '--unpacked',
          unpacked,
          '--store',
          store,
          '--icon',
          icon,
          '--out',
          out,
          '--version',
          '0.5.0-rc1'
        ],
        { encoding: 'utf8' }
      )
      expect(build.status, `${build.stderr}\n${build.stdout}`).toBe(0)
      const deb = join(out, 'fluyt-runtime_0.5.0~rc1_amd64.deb')
      expect(existsSync(deb)).toBe(true)

      const dpkg = (args: string[]) =>
        spawnSync('dpkg-deb', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
      expect(dpkg(['-f', deb, 'Package']).stdout.trim()).toBe('fluyt-runtime')
      expect(dpkg(['-f', deb, 'Version']).stdout.trim()).toBe('0.5.0~rc1')
      expect(dpkg(['-f', deb, 'Architecture']).stdout.trim()).toBe('amd64')

      const listing = dpkg(['--contents', deb])
      expect(listing.status, listing.stderr).toBe(0)
      const names = listing.stdout
        .split(/\r?\n/)
        .map((line) => {
          const m = / \.\/(.+?)(?: -> .*)?$/.exec(line)
          return m ? m[1] : ''
        })
        .filter((name) => name !== '')
      for (const path of [
        'opt/fluyt/fluyt-runtime',
        'opt/fluyt/resources/app.asar',
        'usr/bin/fluyt-runtime',
        'usr/bin/fluyt-store',
        'usr/share/fluyt/fluyt-store/package.json',
        'usr/share/fluyt/fluyt-store.seed',
        'usr/share/applications/fluyt-fluyt-store.desktop',
        'usr/share/icons/hicolor/256x256/apps/fluyt-runtime.png'
      ]) {
        expect(names).toContain(path)
      }
      expect(names.some((name) => /(^|\/)install\.sh$/.test(name))).toBe(false)
      expect(names.some((name) => name.startsWith('opt/fluyt/fluyt-store'))).toBe(false)

      const extracted = join(work, 'extracted')
      expect(dpkg(['-x', deb, extracted]).status).toBe(0)
      expect(readlinkSync(join(extracted, 'usr', 'bin', 'fluyt-runtime'))).toBe('/opt/fluyt/fluyt-runtime')
      expect(readFileSync(join(extracted, 'usr', 'share', 'applications', 'fluyt-fluyt-store.desktop'), 'utf8')).toContain(
        'Exec=/usr/bin/fluyt-store'
      )
      const seedStampFile = join(extracted, 'usr', 'share', 'fluyt', 'fluyt-store.seed')
      expect(readFileSync(seedStampFile, 'utf8').trim()).toMatch(/^[0-9a-f]{64}$/)

      const home = join(work, 'home')
      const argsFile = join(work, 'runtime-args.txt')
      const fakeRuntime = join(work, 'fake-runtime.sh')
      writeExecutable(fakeRuntime, '#!/bin/sh\nprintf \'%s\\n\' "$@" > "$FLUYT_TEST_ARGS"\n')
      const env = {
        ...process.env,
        FLUYT_HOME: home,
        FLUYT_STORE_SEED: join(extracted, 'usr', 'share', 'fluyt', 'fluyt-store'),
        FLUYT_RUNTIME: fakeRuntime,
        FLUYT_TEST_ARGS: argsFile
      }
      const wrapper = join(extracted, 'usr', 'bin', 'fluyt-store')
      const first = spawnSync(wrapper, [], { env, encoding: 'utf8' })
      expect(first.status, first.stderr).toBe(0)

      const storeDir = join(home, 'apps', 'fluyt-store')
      expect(existsSync(join(storeDir, 'package.json'))).toBe(true)
      expect(existsSync(join(storeDir, 'main.js'))).toBe(true)
      expect(readFileSync(argsFile, 'utf8').trim().split('\n')[0]).toBe(storeDir)

      writeFileSync(join(storeDir, 'keep.txt'), 'existing store')
      writeFileSync(join(env.FLUYT_STORE_SEED, 'new-seed.txt'), 'new seed')
      const second = spawnSync(wrapper, [], { env, encoding: 'utf8' })
      expect(second.status, second.stderr).toBe(0)
      expect(readFileSync(join(storeDir, 'keep.txt'), 'utf8')).toBe('existing store')
      expect(existsSync(join(storeDir, 'new-seed.txt'))).toBe(false)

      writeFileSync(seedStampFile, 'refreshed-seed-stamp\n')
      const third = spawnSync(wrapper, [], { env, encoding: 'utf8' })
      expect(third.status, third.stderr).toBe(0)
      expect(existsSync(join(storeDir, 'keep.txt'))).toBe(false)
      expect(readFileSync(join(storeDir, 'new-seed.txt'), 'utf8')).toBe('new seed')
      expect(readFileSync(join(home, 'apps', '.fluyt-store-seed'), 'utf8').trim()).toBe('refreshed-seed-stamp')
    } finally {
      rmSync(work, { recursive: true, force: true })
    }
  })
})
