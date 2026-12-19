/**
 * Dago's backend: shipped inside the package, spawned by @fluyt/app-kit as its own process.
 *
 * It needs no configuration: `fluyt build` compiles this
 * file (together with the `backendStore.ts` it imports) into `backend.js` at the package root,
 * and @fluyt/app-kit starts a process for it.
 * All data handling lives here — the renderer keeps only dialogs and display, and the preload
 * bridge has no file surface.
 *
 * The wire and its rules (the @fluyt/app-kit backend protocol):
 *   - the FIRST thing after start is `{ ready: true }`; only then does the app shell feed calls in;
 *   - the app shell sends `{ seq, method, payload }`; the reply is `{ seq, ok: true, value }` or `{ seq, ok: false, error }`;
 *   - the data directory comes from `FLUYT_DATA_DIR` — the same directory the renderer talks about, old data stays put.
 *
 * A crash never drags the window down: in-flight calls hear "backend program exited", and the next
 * call wakes a fresh process.
 */

import { mkdir, copyFile, readFile, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { handle, type BackendIo } from './backendStore'

/** The message port @fluyt/app-kit (utilityProcess) hands us — Electron's typings aren't here; declare the shape we use */
interface ParentPort {
  on(event: 'message', handler: (ev: { data?: { seq?: number; method?: string; payload?: unknown } }) => void): void
  postMessage(message: unknown): void
}

const parent = (process as unknown as { parentPort: ParentPort }).parentPort
const DATA_DIR = process.env.FLUYT_DATA_DIR ?? '.'

/** The real-disk io: create the parent dir before writing, report the reason when a read fails */
const io: BackendIo = {
  dataPath: (name) => join(DATA_DIR, name),

  readText: async (path) => {
    try {
      return await readFile(path, 'utf8')
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw e
    }
  },

  writeText: async (path, text) => {
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, text, 'utf8')
  },

  copyFile: async (source, target) => {
    await mkdir(dirname(target), { recursive: true })
    await copyFile(source, target)
  },

  removeFile: (path) => unlink(path)
}

parent.on('message', (event) => {
  const { seq, method, payload } = event.data ?? {}
  void handle(String(method), payload, io)
    .then((value) => parent.postMessage({ seq, ok: true, value }))
    .catch((e: unknown) => {
      // The error sent back to the frontend is plain speech meant to be shown to the user — never a stack trace
      parent.postMessage({ seq, ok: false, error: e instanceof Error ? e.message : String(e) })
    })
})

parent.postMessage({ ready: true })
