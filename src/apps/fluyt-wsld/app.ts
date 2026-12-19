import type { AppMeta } from '@fluyt/app-kit'


export const app: AppMeta = {
  name: 'Fluyt Wsld',
  description: 'A graphical shell for WSL containers and images: lists, start/stop/delete, logs, and composing run commands',
  // The two-column layout controls its own margins
  flush: true,
  frameless: true
}
