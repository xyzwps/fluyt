import { describe, expect, it } from 'vitest'
import { appProblems, fluytConfigProblems, platformIdOf, platformIssue } from '@fluyt/contract'

describe('fluytConfigProblems', () => {
  it('accepts omitted / null platforms and a valid platform list', () => {
    expect(fluytConfigProblems({})).toEqual([])
    expect(fluytConfigProblems({ platforms: null })).toEqual([])
    expect(fluytConfigProblems({ platforms: ['windows', 'linux'] })).toEqual([])
  })

  it('rejects non-objects, unknown keys and unknown platforms', () => {
    expect(fluytConfigProblems([]).join('\n')).toContain('must be a JSON object')
    const problems = fluytConfigProblems({ platform: ['windows'], platforms: ['android'] }).join('\n')
    expect(problems).toContain('unknown field')
    expect(problems).toContain('unknown entries')
  })
})

describe('appProblems', () => {
  const pkg = { name: 'my-app', productName: 'My App', version: '1.2.3', main: 'out/main.js' }

  it('derives app info from the app package.json', () => {
    const r = appProblems({ packageJson: pkg, entries: ['out/main.js', 'package.json'] })
    expect(r.problems).toEqual([])
    expect(r.app).toEqual({ id: 'my-app', name: 'My App', version: '1.2.3' })
    expect(r.main).toBe('out/main.js')
  })

  it('falls back to name and index.js when productName / main are absent', () => {
    const r = appProblems({
      packageJson: { name: 'my-app', version: '1.0.0' },
      entries: ['index.js']
    })
    expect(r.problems).toEqual([])
    expect(r.app).toEqual({ id: 'my-app', name: 'my-app', version: '1.0.0' })
    expect(r.main).toBe('index.js')
  })

  it('reads platforms from optional fluyt.json and rejects other keys', () => {
    const ok = appProblems({
      packageJson: pkg,
      fluytJson: { platforms: ['windows'] },
      entries: ['out/main.js']
    })
    expect(ok.problems).toEqual([])
    expect(ok.app?.platforms).toEqual(['windows'])

    const nulled = appProblems({
      packageJson: pkg,
      fluytJson: { platforms: null },
      entries: ['out/main.js']
    })
    expect(nulled.problems).toEqual([])
    expect(nulled.app?.platforms).toBeUndefined()

    const bad = appProblems({
      packageJson: pkg,
      fluytJson: { platform: ['windows'] },
      entries: ['out/main.js']
    })
    expect(bad.app).toBeNull()
    expect(bad.problems.join('\n')).toContain('unknown field')
  })

  it('rejects a main entry missing from the app directory', () => {
    const r = appProblems({ packageJson: pkg, entries: ['package.json'] })
    expect(r.app).toBeNull()
    expect(r.problems.join('\n')).toContain('not in the app directory')
  })

  it('reports all package.json problems at once', () => {
    const r = appProblems({
      packageJson: { name: 'Bad_ID', version: '', main: '../escape.js' },
      entries: []
    })
    const problems = r.problems.join('\n')
    expect(problems).toContain('cannot be the app id')
    expect(problems).toContain('no version')
    expect(problems).toContain('not a path inside the app directory')
  })

  it('maps node platforms and checks the platform gate', () => {
    expect(platformIdOf('win32')).toBe('windows')
    expect(platformIdOf('freebsd')).toBe('unknown')
    expect(platformIssue({ name: 'My App', platforms: ['windows'] }, 'linux')).toContain('only available on windows')
    expect(platformIssue({ name: 'My App' }, 'linux')).toBeNull()
  })
})
