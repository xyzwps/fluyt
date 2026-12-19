/**
 * The canvas editor's backend: shipped inside the package, started by @fluyt/app-kit as its own process.
 *
 * It needs no configuration: `fluyt build` compiles this file
 * (together with the `backendStore.ts` it imports) into `backend.js` at the package root,
 * and @fluyt/app-kit starts a process for it.
 * Everything that touches the disk lives here — export writes, picked files, storing font copies;
 * the render side is left with the canvas and the dialogs, so the preload bridge needs no fs surface.
 *
 * The wire and its rules (the @fluyt/app-kit backend protocol):
 *   - the **first thing** after start-up is sending `{ ready: true }`; only then does the app shell
 *     feed calls in;
 *   - the app shell sends `{ seq, method, payload }`, the reply is `{ seq, ok: true, value }`
 *     or `{ seq, ok: false, error }`;
 *   - the data directory comes from `FLUYT_DATA_DIR` — the same directory the render side is
 *     told about, so font copies stay put.
 *
 * Its crash does not drag the window down: calls in flight hear 「后端程序中途退出」 (app-kit's
 * own wording), and the next call brings up a fresh process.
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { handle, type BackendIo } from './backendStore'

/** The message port @fluyt/app-kit (utilityProcess) hands over — Electron's typings are not in scope here, so declare the shape we need */
interface ParentPort {
  on(event: 'message', handler: (ev: { data?: { seq?: number; method?: string; payload?: unknown } }) => void): void
  postMessage(message: unknown): void
}

const parent = (process as unknown as { parentPort: ParentPort }).parentPort
const DATA_DIR = process.env.FLUYT_DATA_DIR ?? '.'

/** The real on-disk io: create the parent directory before writing, and return null rather than throwing when a read fails */
const io: BackendIo = {
  dataPath: (name) => join(DATA_DIR, name),

  readBytes: async (path) => {
    try {
      const buf = await readFile(path)
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw e
    }
  },

  writeBytes: async (path, data) => {
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, data)
  }
}

parent.on('message', (event) => {
  const { seq, method, payload } = event.data ?? {}
  void handle(String(method), payload, io)
    .then((value) => parent.postMessage({ seq, ok: true, value }))
    .catch((e: unknown) => {
      // the error we hand back to the front end is plain speech meant to be read aloud — never a stack trace

      parent.postMessage({ seq, ok: false, error: e instanceof Error ? e.message : String(e) })
    })
})

parent.postMessage({ ready: true })
