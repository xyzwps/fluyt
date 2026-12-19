# fluyt (0.5) architecture

The top-level design is [docs/fluyt.md](fluyt.md):

```
FluytApp := ElectronApp - Chromium - Node.js [+ FluytAppConfig]
```

## What changed from 0.4

0.4 shipped an SDK, a host DOM, a preload bridge (`window.fluyt`), an injected theme/i18n layer and a custom
scaffold. Apps could only be developed inside that frame. 0.5 removes all of it:

- **A Fluyt app is a standard Electron app.** Its main process, preload, renderer and window chrome are its
  own. If `electron <dir>` runs it, fluyt can package and install it — no code changes, no SDK import, no
  fluyt-specific manifest in the source beyond an optional `platforms` list.
- **The builder packages, it does not wrap a framework.** It validates the runnable app directory and writes
  a `.fluyt` file: a zip with one root folder named by the app id. Installing is simply unzipping it into
  `~/.fluyt/apps` (getting `~/.fluyt/apps/<id>/`). There is no projected manifest and no separate installer
  format per app.
- **The runtime is a shared Electron install with a launcher.** It gives an app only what Electron itself cannot
  know: per-app identity, per-app `userData`, Windows taskbar grouping / Linux desktop name, and an optional
  screenshot hook. It launches the app's main entry straight from its installed directory. Everything else is
  the app's own Electron.
- **Fluyt Store manages apps.** Fluyt Store installs apps from the tap or from `.fluyt` files dropped into its
  window, creates shortcuts / desktop launchers, launches / upgrades / uninstalls apps, recreates shortcuts for
  manually unzipped apps, and upgrades itself and the runtime. There is no command-line app manager.

Removed from the public/developer surface on the `0.5.0-snapshot` branch: `fluyt-sdk`, the
`create-fluyt-app` scaffold, the spec-book / `casecov` machinery, the 0.4 apps, the custom
`fluyt://` protocol, single-instance forwarding, the identity gate, public `backend.js`
conventions, CSP injection, projected `fluyt.json` manifests, and the per-app zip/installer split.
`@fluyt/app-kit` and `@fluyt/components` survive only as private in-repo shared
code for our own apps — they are not part of the external contract or published SDK.

## Packages

```
src/shared/contract   @fluyt/contract   shape rules shared by builder, runtime, Store and release tooling
src/shared/app-kit    @fluyt/app-kit    private app-side shell for our apps (renderer host, system theme/lang, IPC bridge, preload)
src/shared/components @fluyt/components private shared component library (Radix + Tailwind)
src/cli               @fluyt/cli        `build` + `dev` verbs, bin `fluyt`
src/runtime           @fluyt/runtime    shared runtime (Electron main only, no preload/renderer)
src/apps/<id>         explicit Electron app project (package.json with electron, @fluyt/cli, deps, build/start scripts)
src/apps/fluyt-store  Fluyt Store, the app manager (tap client + drag-and-drop .fluyt installer)
```

- `@fluyt/contract` is the single source of truth for "what a fluyt app looks like": app-id shape, platform
  ids, path safety, `fluytConfigProblems`, and `appProblems` (validating `package.json` + optional `fluyt.json`).
  The builder, runtime, Store and release scripts all call the compiled `dist/`, so there is no second copy to
  drift.
- `@fluyt/cli` exports `packageApp` (validates a runnable Electron app directory and writes
  `<out>/<id>-<version>.fluyt`), `buildApp` (builds our React/Vite apps into `<app-dir>/dist` and packages them)
  and `devApp`.
- `@fluyt/app-kit` is private shared plumbing for our own apps only (React mount, preload bridge, settings,
  dialogs, backend process); it is never installed by external authors and `@fluyt/runtime` never imports it.
- `@fluyt/runtime` is private and not published to npm. Its packaged artifacts
  (`release/fluyt-runtime-Setup-*.exe` on Windows, `release/fluyt-runtime_<debian-version>_amd64.deb` on
  Linux) contain only `app.asar` with the compiled `out/main/index.js` inside `resources/`. The Windows
  package also carries the built `fluyt-store` directory next to the runtime: the installer moves it into
  `~/.fluyt/apps/fluyt-store` on every install/upgrade (replacing any existing Store) and removes the payload
  from the runtime directory. The Linux `.deb` installs the runtime under `/opt/fluyt`, provides
  `/usr/bin/fluyt-runtime` and a `/usr/bin/fluyt-store` seed-sync wrapper (which replaces
  `~/.fluyt/apps/fluyt-store` with `/usr/share/fluyt/fluyt-store` when the packaged seed stamp changes,
  keeping `data/fluyt-store` and any Store version updated under an unchanged stamp),
  and ships `/usr/share/applications/fluyt-fluyt-store.desktop`. The runtime process itself never imports or
  names an app.

Dependencies point downward: apps depend on `@fluyt/cli` / `@fluyt/app-kit` / shared app code, never on the
runtime; the runtime never imports or names an app; cli, runtime, Store and publishing scripts all read
`@fluyt/contract`.

## App directory, config and package

A fluyt app directory is just a runnable Electron app directory (the thing `electron <dir>` launches):

- Identity comes from its own `package.json`: `name` is the app id (`^[a-z][a-z0-9-]{0,31}$`; the same id
  names the installed directory, the data directory, the icon files and the taskbar AUMID), `productName` is
  the display name (fallback `name`), `version` is the version, `main` (default `index.js`) is the entry and
  must stay inside the app directory and exist.
- The optional `fluyt.json` at the app directory root may only contain `platforms?: ('windows' | 'macos' |
  'linux')[]`; omitted or `null` means all platforms. Any other key is rejected. There is no projected or
  builder-written manifest — the file is packaged as-is.
- `icon.ico` is optional. When a multi-size 16~256 file sits at the app directory root it is reused as-is (there
  is no icon conversion anywhere in the pipeline) as the Windows taskbar identity icon and shortcut icon; an
  app without one still builds, runs and installs, falling back to Electron's / the runtime's default icon.
- `icon.png` is the optional Linux counterpart at the app directory root (512×512 general practice). It is
  reused as-is for `.desktop` launchers and flattened by the runtime to `~/.fluyt/icons/<id>.png`.
- Relative paths are checked with `isInsideAppPath`: no leading slash, no `..` segment, none of
  `< > : " | ? * % #`.

`fluyt build` writes `<out>/<id>-<version>.fluyt`: a zip whose root contains a single folder `<id>/`
(`<id>/package.json`, `<id>/main.js`, …). That single-root-folder layout is what makes "install = unzip into
`~/.fluyt/apps`" work directly: manual extraction produces `~/.fluyt/apps/<id>/`. Packages built without
runtime dependencies omit `node_modules`; `.git` is always omitted.

## Runtime startup

One app per launch, one process tree per app (no single-instance forwarding, no cross-app shared process).

1. Parse argv: one app directory path, optional `--shot <png>`, everything else is passed to the app. The
   dev-mode `electron src/runtime <app-dir>` leading runtime directory segment is dropped from the app's argv.
2. Read the app-root `package.json` and optional `fluyt.json`, validate with `appProblems`, check the platform
   gate. Failures print a readable reason and exit 1 (with `dialog.showErrorBox` when a GUI is available).
3. Before `app.whenReady`: set `app.setName(name)`, create `~/.fluyt/data/<id>/` and point
   `app.setPath('userData', ...)` at it. A standard app reading `app.getPath('userData')` lands in the per-app
   directory without knowing fluyt exists.
4. Flatten the optional app-root `icon.ico` to `~/.fluyt/icons/<id>.ico` (Windows) and `icon.png` to
   `~/.fluyt/icons/<id>.png` (Linux), each written only when bytes changed; a stale flattened copy is removed
   when a newer app has none.
5. Resolve the app directory's `package.json` `main` (inside the app dir, must be a file), rewrite
   `process.argv` to `[execPath, ...appArgs]`, set the Windows AUMID `dev.xyzwp.fluyt.<id>` and on Linux the
   desktop file name `fluyt-<id>.desktop`.
6. `await import(pathToFileURL(mainPath).href)`. From here the app's own Electron code runs: it creates its
   `BrowserWindow`s, registers its own IPC, loads its own renderer. The runtime adds no DOM, no preload, no
   CSP, no theme, no menus.

Windows taskbar identity is applied through a `browser-window-created` hook (`setAppDetails` with the app's
AUMID, its `icons/<id>.ico` when the app carries `icon.ico`, and a relaunch command shaped like its shortcut:
`Fluyt Runtime.exe "<absolute app directory>"`). All apps execute under the shared `Fluyt Runtime.exe`, so
without this they would share one taskbar group. On Linux the runtime sets Electron's desktop name to the
`.desktop` file written by Store/the system package so window and launcher grouping match. On macOS the hook
is a no-op.

### Known caveat

`app.getAppPath()` points at the runtime, not the installed app directory. Apps must locate their own files with
`__dirname` / `import.meta.url` (standard Electron practice when main is loaded from a known path). Allowing
`app.getAppPath()` to report the app directory would mean intercepting Electron internals; not done in 0.5.

## Data layout

One tree, `fluytHome()` = `FLUYT_HOME` or `~/.fluyt` (source: `src/runtime/main/paths.ts`):

```
~/.fluyt/
  runtime.json        marker written by the runtime at boot: { "version": "<app.getVersion()>" }
  apps/<id>/          installed app directory (Windows installer / Linux Store wrapper seed Fluyt Store; Store lays down other apps; unzipped from .fluyt)
  data/<id>/          app userData (settings, cookies, caches, app files)
  icons/<id>.ico      flattened Windows taskbar icon (only when the app carries icon.ico)
  icons/<id>.png      flattened Linux desktop icon (only when the app carries icon.png)
  staging/            Store download/install scratch space (.fluyt packages, runtime .deb/installer, self-update ready dir)
  logs/
```

The runtime itself is not under `~/.fluyt`: Windows installs it under `C:\Program Files` (all users) or
`%LocalAppData%\Programs` (current user); on Linux it is system-level `/opt/fluyt` with
`/usr/bin/fluyt-runtime`, while per-user apps, data, icons and `runtime.json` stay in `~/.fluyt`. Testing and
screenshots should set `FLUYT_HOME` to a separate directory so verification never touches daily data.

## Tap and Fluyt Store

The tap is a git repository (default `git@github.com:xyzwps/fluyt-tap.git`; any mirror is just a different git
address) holding `apps.json` (JSON array of app entries: `id`, `name`, `description?`, `version`, `platforms?`,
`icon?`, `url`, `sha256`, `size`), `runtime.json` (`version`, `assets` keyed by platform with `url`/`sha256`/`size`)
and `icons/<id>.ico`. `@fluyt/contract` owns the shapes (`tapAppsProblems`, `tapRuntimeProblems`,
`runtimeAssetFor`, `tapEntryMatchProblems`, `compareVersions`), called by both the release tooling and Store.
App assets are `.fluyt` packages (cross-platform zip with a single `<id>/` root folder); the runtime asset is
the NSIS installer on Windows and the system `.deb` package on Linux (`fluyt-runtime_<debian-version>_amd64.deb`;
semver prereleases use `~`, e.g. `0.5.0-rc1` is `0.5.0~rc1`).

`src/apps/fluyt-store` is the client. Its backend (`backend.ts` → `backendCore.ts` + `tapOps.ts` +
`storeOps.ts` + `windowsOps.ts` + `linuxOps.ts` + `download.ts`) shallow-clones/syncs the tap into the app's
cache directory and provides:

- **Install / upgrade from the tap**: download the entry's `.fluyt` package, verify size + SHA-256, extract into
  `staging/` with a zip-slip guard, require one `<id>/` root folder, validate `package.json` + optional
  `fluyt.json` (`appProblems` + `tapEntryMatchProblems`) and the `main` entry, then swap into
  `apps/<id>/` (old dir renamed aside, removed after success). Desktop and Start Menu shortcuts (Windows: target
  the running `Fluyt Runtime.exe` with the app dir argument, app `icon.ico` when present, HKCU uninstall key
  `fluyt-<id>`) or freedesktop `.desktop` launchers in `~/.local/share/applications` and the desktop dir
  (Linux: `Exec` is `/usr/bin/fluyt-runtime "<appDir>"`, app `icon.png` when present).
- **Install from a file**: `.fluyt` files dragged into the Store window are installed through the same
  validate/extract/swap pipeline (the preload resolves the dropped file path via `webUtils.getPathForFile`).
- **Create shortcut**: validates an already-installed app directory (`~/.fluyt/apps/<id>`, including apps
  manually unzipped there) and writes its shortcuts / launchers without re-installing.
- **Uninstall**: removes the app directory, shortcuts/launchers and flattened `icons/<id>.ico`/`.png`; `data/<id>`
  is kept. Store itself cannot be uninstalled.
- **Launch**: starts `Fluyt Runtime.exe "<appDir>"` (Windows: current `process.execPath`) or
  `/usr/bin/fluyt-runtime "<appDir>"` (Linux) detached.
- **Self-update**: the same download/validate flow stages the new Store directory, then a detached helper
  (PowerShell on Windows, bash on Linux) waits for Store's processes to exit, swaps the directories and
  restarts the runtime on the new Store. Allowed only when Store is running from its installed directory.
- **Runtime upgrade**: downloads + verifies the platform asset from `runtime.json`, then a detached helper waits
  for Store to exit and either runs the NSIS installer silently (`/S` + `/allusers` or `/currentuser`; all-users
  upgrades elevate through `Start-Process -Verb RunAs`) or installs the verified `.deb` through
  `pkexec dpkg -i` (asks for system authorization; polkit / `pkexec` is required), then reopens Store via the
  runtime. Progress and errors are logged in `data/fluyt-store/cache/*.log`.

Fluyt Store comes from the runtime package and is replaced whenever the runtime is installed or upgraded: on
Windows the installer moves the bundled Store directory into `~/.fluyt/apps/fluyt-store` (replacing any existing
Store) and creates its shortcuts; on Linux the package ships the seed under `/usr/share/fluyt/fluyt-store` with a
content stamp `/usr/share/fluyt/fluyt-store.seed`, and `/usr/bin/fluyt-store` replaces `~/.fluyt/apps/fluyt-store`
with the seed on the first launch after the stamp changes (an unchanged stamp keeps a self-updated Store), while a
system `.desktop` entry provides the application launcher. Store data under `~/.fluyt/data/fluyt-store` is kept in
all cases. Between runtime installs Store updates itself from the tap like any other app; there is no separate
Store bootstrap installer and no per-app installer for other apps.

## Installers and distribution

- Runtime package: on Windows an assisted NSIS installer (`fluyt-runtime-Setup-<version>-x64.exe`) offers exactly
  two fixed directories on its first page — all users (`C:\Program Files`) or the current user
  (`%LocalAppData%\Programs`) — with no custom directory picker, and carries the built Fluyt Store directory
  next to the runtime. Its `customInstall` hook moves that payload into `~/.fluyt/apps/fluyt-store` on every
  install/upgrade (replacing any existing Store), removes the payload from the runtime directory, and creates Store's
  Desktop + Start Menu shortcuts (target `Fluyt Runtime.exe "<storeDir>"`, `icon.ico` when present);
  `customUnInstall` removes those shortcuts while leaving `apps/` and `data/` untouched. On Linux a system
  `.deb` (`fluyt-runtime_<debian-version>_amd64.deb`) is assembled by `code/make-deb.mjs` from electron-builder's
  unpacked runtime and the built Store payload with `dpkg-deb`: the runtime lands in `/opt/fluyt`,
  `/usr/bin/fluyt-runtime` links to it, `/usr/bin/fluyt-store` is the per-user seed-sync wrapper,
  `/usr/share/fluyt/fluyt-store` holds the seed (with `/usr/share/fluyt/fluyt-store.seed` as its content stamp),
  and `/usr/share/applications/fluyt-fluyt-store.desktop` plus the
  hicolor icon provide the system launcher. Installing it needs admin rights once; per-user apps/data stay in
  `~/.fluyt` and the runtime package itself carries no per-user runtime under `~/.fluyt/runtime`. `resources/`
  stays pure runtime (`app.asar` only).
- Other apps have no standalone installer: they are installed by Fluyt Store from `.fluyt` packages (tap
  downloads or dropped files; package laid down in `~/.fluyt/apps/<id>/` with shortcuts/`.desktop` launchers), or
  manually unzipped into `~/.fluyt/apps` followed by "Create shortcut" in Store. Uninstall leaves `data/<id>`
  alone.
- No code signing yet, so on Windows the first run is stopped once by SmartScreen.
- Tap releases (`.github/workflows/release.yml`, manual `workflow_dispatch`): a Windows + Linux build matrix calls
  the repo scripts and binaries directly (`just` is only a local-dev entry point and is not installed on runners).
  Each build job builds the `fluyt-store` payload and then its runtime artifact; the publish job publishes
  `@fluyt/contract` and `@fluyt/cli` to npm when their version is not on the registry yet (`publish-missing.mjs`),
  builds all apps (`@fluyt/cli build` / `make-release.mjs`), creates GitHub Releases tagged `runtime-v<version>`
  and `app-<id>-v<version>` (assets: Windows `.exe` + Linux `.deb` runtime packages and each app's
  `<id>-<version>.fluyt` + `.sha256`; existing tags are skipped and never overwritten), then merges
  `release/tap-payload/` into the tap repository with `make-release.mjs merge-tap` and pushes it with the
  `TAP_PUSH_TOKEN` PAT. Built app packages are copied to `release/apps/`. Secrets: `NPM_TOKEN`, `TAP_PUSH_TOKEN`.
  GitHub Immutable Releases should be enabled on the repository so published release assets cannot be replaced.

## Screenshot mode

`Fluyt Runtime.exe` (Windows) / `fluyt-runtime` (Linux) `--shot <png> <app-dir>` is a verification hook, not a user-facing feature: after the first
window's `did-finish-load` (or `did-fail-load`) it waits 1.5s for a painted frame, captures the page to PNG, and
quits. `just shot <id>` builds the runtime and all apps, unpacks the newest `dist-apps/<id>-*.fluyt` into
`dist-apps/.run/<id>`, runs this against it (optional isolated `FLUYT_HOME`) and leaves the PNG in `shots/`
(not committed).

## Tests

Vitest suites cover the contract shape rules and config checks, the builder's `.fluyt` packaging and refusals, the
Debian runtime package assembly and seed-sync wrapper (`code/make-deb.mjs`: system layout, Store seed stamp,
Store replaced when the stamp changes, unchanged stamp keeps the installed Store), and the runtime's package.json/config reading / taskbar-icon sync / path-escape
refusal. The end-to-end proof is the sample app: build it into a `.fluyt`, unpack/launch it via the runtime,
confirm the window renders and `app.getPath('userData')` resolves to `data/<id>` (`just shot`).
