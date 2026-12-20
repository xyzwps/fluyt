import type { AppApi } from '@fluyt/app-kit'
import { IconButton, useDict } from '@fluyt/app-kit'
import { AppShell } from '@fluyt/app-kit/shell'
import { Button, Spinner } from '@fluyt/components'
import { useEffect, useRef, useState, type DragEvent, type JSX } from 'react'
import { STR } from './lang'
import './fluyt-store.css'

/**
 * Store: install apps by dropping `.fluyt` files into the window, list installed apps,
 * launch / uninstall them and recreate shortcuts for manually unpacked apps.
 */

interface InstalledApp {
  id: string
  name: string
  version: string
}

interface Inventory {
  apps: InstalledApp[]
  runtimeVersion: string | null
}

interface InstallResult {
  id: string
  name: string
  version: string
  restarting: boolean
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

export default function StoreApp({ api }: { api: AppApi }): JSX.Element {
  const { t } = useDict(STR)

  const [inventory, setInventory] = useState<Inventory | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)

  const requestRef = useRef(0)
  const noticeTimerRef = useRef<number | null>(null)
  const dragDepthRef = useRef(0)

  function showNotice(text: string): void {
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current)
    setNotice(text)
    noticeTimerRef.current = window.setTimeout(() => {
      noticeTimerRef.current = null
      setNotice(null)
    }, 4500)
  }

  async function refresh(): Promise<void> {
    const seq = ++requestRef.current
    setLoading(true)
    setError(null)
    try {
      const inv = await api.backend.invoke<Inventory>('inventory:list')
      if (seq !== requestRef.current) return
      setInventory(inv)
    } catch (e) {
      if (seq !== requestRef.current) return
      setError(errorMessage(e))
    } finally {
      if (seq === requestRef.current) setLoading(false)
    }
  }

  useEffect(() => {
    void refresh()
    return () => {
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current)
    }
  }, [api])

  async function installFiles(files: File[]): Promise<void> {
    if (busy !== null) return
    const packages = files.filter((file) => file.name.toLowerCase().endsWith('.fluyt'))
    if (packages.length === 0) {
      setError(t('drop.onlyFluyt'))
      return
    }
    setBusy('install-file')
    setError(null)
    setNotice(null)
    try {
      let last: InstallResult | null = null
      for (const file of packages) {
        const path = api.files.pathFor(file)
        if (!path) throw new Error(t('drop.onlyFluyt'))
        const result = await api.backend.invoke<InstallResult>('app:installFile', { path })
        if (result.restarting) {
          showNotice(t('notice.selfRestarting', { version: result.version }))
          window.setTimeout(() => {
            void api.window.close()
          }, 1000)
          return
        }
        last = result
      }
      if (last !== null) showNotice(t('notice.installed', { name: last.name, version: last.version }))
      await refresh()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(null)
    }
  }

  function hasFiles(event: DragEvent<HTMLDivElement>): boolean {
    return Array.from(event.dataTransfer.types).includes('Files')
  }

  function onDragEnter(event: DragEvent<HTMLDivElement>): void {
    if (!hasFiles(event)) return
    event.preventDefault()
    dragDepthRef.current += 1
    if (busy === null) setDragging(true)
  }

  function onDragOver(event: DragEvent<HTMLDivElement>): void {
    if (!hasFiles(event)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = busy === null ? 'copy' : 'none'
  }

  function onDragLeave(event: DragEvent<HTMLDivElement>): void {
    if (!hasFiles(event)) return
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
    if (dragDepthRef.current === 0) setDragging(false)
  }

  function onDrop(event: DragEvent<HTMLDivElement>): void {
    if (!hasFiles(event)) return
    event.preventDefault()
    dragDepthRef.current = 0
    setDragging(false)
    if (busy !== null) return
    void installFiles(Array.from(event.dataTransfer.files))
  }

  async function createShortcutFor(app: InstalledApp): Promise<void> {
    if (busy !== null) return
    setBusy(`shortcut:${app.id}`)
    setError(null)
    setNotice(null)
    try {
      await api.backend.invoke('app:createShortcut', { id: app.id })
      showNotice(t('notice.shortcutCreated', { name: app.name }))
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(null)
    }
  }

  async function launchInstalled(app: InstalledApp): Promise<void> {
    if (busy !== null) return
    setBusy(`launch:${app.id}`)
    setError(null)
    try {
      await api.backend.invoke('app:launch', { id: app.id })
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(null)
    }
  }

  async function uninstallInstalled(app: InstalledApp): Promise<void> {
    if (busy !== null) return
    if (!window.confirm(t('confirm.uninstall', { name: app.name, id: app.id }))) return
    setBusy(`uninstall:${app.id}`)
    setError(null)
    setNotice(null)
    try {
      await api.backend.invoke('app:uninstall', { id: app.id })
      showNotice(t('notice.uninstalled', { name: app.name }))
      await refresh()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(null)
    }
  }

  const runtimeInstalled = inventory?.runtimeVersion ?? null

  return (
    <AppShell settingsOpen={settingsOpen} onSettingsOpenChange={setSettingsOpen}>
      <div
        className="store"
        onDragEnter={onDragEnter}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        {dragging && <div className="store__drop">{t('drop.hint')}</div>}
        <div className="store__bar">
          <div className="store__hint">{t('drop.hint')}</div>
          <div className="store__bar-end">
            <IconButton
              icon="refresh"
              label={t('action.refresh')}
              testId="store-refresh"
              disabled={loading || busy !== null}
              onClick={() => void refresh()}
            />
          </div>
        </div>

        <div className="store__body">
          {notice !== null && (
            <div className="store__banner store__banner--ok" data-test="store-notice">
              {notice}
            </div>
          )}
          {error !== null && (
            <div className="store__banner store__banner--error" data-test="store-error">
              {error}
            </div>
          )}

          {loading && inventory === null && error === null && (
            <div className="placeholder">
              <Spinner label={t('state.loading')} />
              <span>{t('state.loading')}</span>
            </div>
          )}

          {inventory !== null && (
            <>
              <div className="store__section">
                <div className="store__section-title">{t('section.runtime')}</div>
                <div className="store__item" data-test="installed-runtime">
                  <div className="store__item-main">
                    <div className="store__item-head">
                      <span className="store__item-name">{t('runtime.name')}</span>
                    </div>
                    <div className="store__item-desc">
                      {runtimeInstalled !== null
                        ? t('installed.version', { version: runtimeInstalled })
                        : t('state.noRuntime')}
                    </div>
                  </div>
                </div>
              </div>

              <div className="store__section">
                <div className="store__section-title">
                  {t('section.apps', { count: inventory.apps.length })}
                </div>
                {inventory.apps.length === 0 ? (
                  <div className="store__empty">{t('state.emptyInstalled')}</div>
                ) : (
                  <ul className="store__list">
                    {inventory.apps.map((app) => (
                      <li key={app.id} className="store__item" data-test={`installed-${app.id}`}>
                        <div className="store__item-main">
                          <div className="store__item-head">
                            <span className="store__item-name">{app.name}</span>
                            <span className="store__item-id">{app.id}</span>
                          </div>
                        </div>
                        <div className="store__item-side">
                          <span className="store__item-version">{app.version}</span>
                          <div className="store__item-actions">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              data-test={`launch-${app.id}`}
                              disabled={busy !== null}
                              onClick={() => void launchInstalled(app)}
                            >
                              {busy === `launch:${app.id}` ? t('action.launching') : t('action.launch')}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              data-test={`shortcut-${app.id}`}
                              disabled={busy !== null}
                              onClick={() => void createShortcutFor(app)}
                            >
                              {busy === `shortcut:${app.id}` ? t('action.creatingShortcut') : t('action.createShortcut')}
                            </Button>
                            {app.id !== 'fluyt-store' && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="store__danger"
                                data-test={`uninstall-${app.id}`}
                                disabled={busy !== null}
                                onClick={() => void uninstallInstalled(app)}
                              >
                                {busy === `uninstall:${app.id}` ? t('action.uninstalling') : t('action.uninstall')}
                              </Button>
                            )}
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </AppShell>
  )
}
