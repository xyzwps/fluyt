import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve, sep } from 'node:path'
import { unzipSync } from 'fflate'

/** Safe `.fluyt` zip extraction: refuses absolute paths and any entry escaping destDir. */

const MAX_ZIP_ENTRIES = 20_000
const MAX_UNCOMPRESSED_BYTES = 1024 * 1024 * 1024

export async function extractZip(zipFile: string, destDir: string): Promise<void> {
  const bytes = await readFile(zipFile)
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(new Uint8Array(bytes))
  } catch (e) {
    throw new Error(`the package is not a valid zip: ${e instanceof Error ? e.message : String(e)}`)
  }
  const entries = Object.entries(files)
  if (entries.length === 0) throw new Error('the package is empty')
  if (entries.length > MAX_ZIP_ENTRIES) throw new Error('the package has too many files')

  const root = resolve(destDir)
  await mkdir(root, { recursive: true })
  let total = 0
  for (const [rawName, data] of entries) {
    if (rawName.endsWith('/')) continue
    const rel = rawName.replace(/\\/g, '/')
    if (rel.startsWith('/') || /^[A-Za-z]:/.test(rel)) {
      throw new Error(`unsafe path in package: ${rawName}`)
    }
    const parts = rel.split('/')
    if (parts.some((p) => p === '' || p === '.' || p === '..')) {
      throw new Error(`unsafe path in package: ${rawName}`)
    }
    total += data.byteLength
    if (total > MAX_UNCOMPRESSED_BYTES) throw new Error('the package is too large')
    const target = resolve(root, ...parts)
    if (!target.startsWith(root + sep)) {
      throw new Error(`unsafe path in package: ${rawName}`)
    }
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, data)
  }
}
