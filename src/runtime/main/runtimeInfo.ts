import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fluytHome } from './paths'

export const RUNTIME_INFO_FILE = 'runtime.json'

/** Record the running runtime's version so Fluyt Store can show the installed runtime */
export function recordRuntimeVersion(version: string): string {
  const home = fluytHome()
  mkdirSync(home, { recursive: true })
  const file = join(home, RUNTIME_INFO_FILE)
  writeFileSync(file, JSON.stringify({ version }, null, 2) + '\n')
  return file
}
