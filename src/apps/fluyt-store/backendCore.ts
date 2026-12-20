import { createShortcut, installAppFromFile, launchApp, uninstallApp } from './storeOps'
import { listInstalled, type BackendEnv } from './inventory'

export type { BackendEnv, InstalledApp, Inventory } from './inventory'
export type { InstallResult } from './storeOps'

export async function handle(method: string, payload: unknown, env: BackendEnv): Promise<unknown> {
  const args = (payload ?? {}) as { id?: unknown; path?: unknown }
  switch (method) {
    case 'inventory:list':
      return listInstalled(env)
    case 'app:installFile':
      return installAppFromFile(args.path, env)
    case 'app:createShortcut':
      return createShortcut(args.id, env)
    case 'app:uninstall':
      return uninstallApp(args.id, env)
    case 'app:launch':
      return launchApp(args.id, env)
    default:
      throw new Error(`unknown backend method: ${method}`)
  }
}
