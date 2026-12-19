# Fluyt

The top-level design is [docs/fluyt.md](docs/fluyt.md):
`FluytApp := ElectronApp - Chromium - Node.js [+ FluytAppConfig]`.

fluyt is a shared **Fluyt Runtime** (an Electron runtime you install once and all Fluyt apps on
your machine share) plus a small **builder** (`@fluyt/cli`) that packages a standard Electron app
directory into a `.fluyt` file. **Fluyt Store** is the Fluyt app that installs, updates and
removes every other Fluyt app; it is installed together with Fluyt Runtime. Windows and Linux
(Debian family / freedesktop desktops) are supported; macOS is not adapted yet.

It addresses the age-old problem with personal tools: every new little tool means installing
another Electron, opening another repo, configuring the build again — and after two uses you
can't be bothered to open it. In fluyt, the runtime is installed once, each tool is a small
`.fluyt` package, and every tool installs from Fluyt Store and leaves a shortcut behind.

## The 0.5 model

**A Fluyt app is a standard Electron app.** You develop it with whatever Electron scaffolding
you already use (electron-vite, Electron Forge, or plain JS like the sample `fluyt-hello`).
There is no fluyt SDK, no host DOM, no preload bridge: your main process, preload, renderer and
window chrome are your own. If `electron <dir>` runs it, fluyt can package and install it —
without changing a line of app code.

**The builder packages a runnable Electron app directory into a `.fluyt` file.** `fluyt build`
validates the app with `@fluyt/contract` and writes `<out>/<id>-<version>.fluyt`. It is a zip
file with one root folder named by the app id (`<id>/package.json`, …), so unzipping it into
`~/.fluyt/apps` installs the app at `~/.fluyt/apps/<id>/`. There is no projected manifest and
no CLI for managing installed apps.

**The optional Fluyt App Config is tiny.** `fluyt.json` at the app directory root may only
contain `platforms?: ('windows' | 'macos' | 'linux')[]`; omitted or `null` means all platforms.
Everything else comes from the app's own `package.json` (`name` is the app id, `productName` the
display name, `version`, `main`).

**Fluyt Runtime is a shared Electron install with a thin launcher.** Install it once; installing
it also installs Fluyt Store. On Windows the installer offers all users (`C:\Program Files`) or
the current user (`%LocalAppData%\Programs`); on Linux it is a system `.deb` under `/opt/fluyt`
with `/usr/bin/fluyt-runtime`. When an app is started from its shortcut, the runtime validates
`~/.fluyt/apps/<id>` (package.json + optional `fluyt.json`), points `app.getPath('userData')` at
`~/.fluyt/data/<id>`, gives the window its own identity and icon (Windows taskbar identity /
Linux `.desktop` name), and runs the app's own main entry. The runtime process knows no specific
app; the runtime package only carries Fluyt Store as a first-install payload (the Windows
installer moves `fluyt-store` into `~/.fluyt/apps/fluyt-store`; on Linux `/usr/bin/fluyt-store`
copies the `/usr/share/fluyt/fluyt-store` seed there on first launch; an existing Store is kept).

**One app, one process tree.** Each launched app is its own Electron app (no cross-app shared
process, no single-instance forwarding). Multiple apps share the installed runtime files and
nothing else.

Data lives under `~/.fluyt/data/<id>/`; uninstalling an app removes only its install directory,
shortcuts and uninstall entry — this data is **left alone**.

## Installing and running apps

Apps are installed through **Fluyt Store** in two ways:

1. Pick an app from the store's app list (the tap) and install it.
2. Drag a `.fluyt` file into Fluyt Store.

Installing from Fluyt Store also creates the app's desktop shortcut (called a launcher on Linux;
we call them shortcuts uniformly). Installation itself is just unzipping into `~/.fluyt/apps`:
you can manually unzip a `.fluyt` file into `~/.fluyt/apps` if you want — it simply has no
shortcut yet. Open Fluyt Store and use "Create shortcut" to recreate it. Run installed apps from
their shortcuts.

## What's inside

| | Name | What it does |
| --- | --- | --- |
| `src/apps/*` | apps | Explicit Electron projects (`package.json` with `electron`, `@fluyt/cli`, app deps and `build`/`start` scripts): React apps built by `fluyt build` into `dist/`, plus the plain-JS sample `fluyt-hello` |
| `src/apps/fluyt-store` | Fluyt Store | The Fluyt app that manages other Fluyt apps from the tap or dropped `.fluyt` files |
| `src/cli` | `@fluyt/cli` | `fluyt build` (build + package as `.fluyt`) and `fluyt dev` |
| `src/runtime` | `@fluyt/runtime` | Shared runtime / launcher; its installer carries the Fluyt Store seed |
| `src/shared/contract` | `@fluyt/contract` | App shape rules shared by builder, runtime, Store and release tooling |
| `src/shared/app-kit` | `@fluyt/app-kit` | Private shared app-side shell for our own apps (renderer host, auto theme/language, IPC bridge, settings, dialogs, backend process) |
| `src/shared/components` | `@fluyt/components` | Private shared component library (Radix + Tailwind) |
| `src/shared/textdecode` | `@fluyt/textdecode` | Private shared text-decoding helper |

## How to use it

On Windows:

1. **Install the runtime**: double-click `fluyt-runtime-Setup-<version>-x64.exe`. The wizard lets
   you install for all users (`C:\Program Files`) or only for you (`%LocalAppData%\Programs`). It
   also installs **Fluyt Store** into your `~/.fluyt/apps/fluyt-store` (keeping an existing Store)
   and creates its Desktop + Start Menu shortcuts.
2. **Install apps**: open **Fluyt Store** from its shortcut, browse the tap and install any app,
   or drag a `.fluyt` file into the window. Store lays each app directory into `~/.fluyt/apps/<id>/`
   and creates its Desktop + Start Menu shortcuts.
3. **Open an app**: double-click the shortcut — the window opens directly, no confirmation gates.

On Linux (Debian family; one admin authentication for the runtime package, per-user apps/data need no root):

1. **Install the runtime**: install the `.deb` package:
   ```bash
   sudo apt install ./fluyt-runtime_<debian-version>_amd64.deb
   ```
   Semver prereleases use `~` in the Debian version (for example `0.5.0-rc1` is `0.5.0~rc1`). The package
   lays the shared runtime into `/opt/fluyt`, provides `/usr/bin/fluyt-runtime`, and installs the Fluyt Store
   application launcher. On Store's first launch, `/usr/bin/fluyt-store` seeds Fluyt Store into the current
   user's `~/.fluyt/apps/fluyt-store` (keeping an existing Store); per-user apps and data stay under
   `~/.fluyt`.
2. **Install apps**: open **Fluyt Store** from the applications launcher, browse the tap and install any app,
   or drag a `.fluyt` file into the window. Store lays each app directory into `~/.fluyt/apps/<id>/` and
   writes `fluyt-<id>.desktop` launchers into `~/.local/share/applications` and the user's desktop directory.
3. **Open an app**: start it from the desktop/application launcher — the window opens directly.

Runtime upgrades from inside Store download the new package (Windows installer or Linux `.deb`) and
install it with the right privilege level (Windows all-users installs elevate; Linux uses
`pkexec`/`dpkg`), then reopen Store when finished.

There is no code signing, so on Windows the first run gets stopped once by SmartScreen — click "Run anyway".

## Want to write your own app

Build a normal Electron app directory that `electron <dir>` (or your built production output) can launch:
`package.json` with `name` (the app id, lowercase letters/digits/hyphens), `productName`, `version`, `main`,
your built main/preload/renderer, the production `node_modules` it needs, an optional multi-size `icon.ico`
for Windows, and an optional `icon.png` (e.g. 512×512) for Linux at the directory root. Optionally add a
`fluyt.json` with only `platforms` (`windows` / `macos` / `linux`).

Then install `@fluyt/cli` and package it:

```bash
npm i -D @fluyt/cli
npx fluyt build <app-dir> --out dist-apps   # writes dist-apps/<id>-<version>.fluyt
```

Publish the `.fluyt` by updating the app entry in the `fluyt-tap` repository, or send the `.fluyt` file
directly to users (they drag it into Fluyt Store). In this repo the sample app runs with:

```bash
just build-apps                            # packages src/apps/* into dist-apps/<id>-<version>.fluyt
just shot fluyt-hello                      # unpacks the .fluyt under the runtime and screenshots it
```

No file on the runtime side changes when you add an app.

## Developing this repo

Requires Windows or Linux, Node.js `^20.19.0 || >=22.12.0`, [pnpm](https://pnpm.io/), [just](https://github.com/casey/just), and `dpkg-deb` on Linux (part of Debian's `dpkg`, used to build the `.deb` runtime package):

```bash
pnpm install
just build-apps    # packages the apps into dist-apps/*.fluyt
just compile       # builds the runtime main process
just dev dago              # Vite dev server + Electron for a React app
just start fluyt-hello     # unpacks the .fluyt and runs it under the runtime
just check         # typecheck + unit tests
just build         # runtime package (Windows NSIS .exe / Linux .deb) with bundled Fluyt Store payload
```

`just` with no argument lists all recipes; [justfile](justfile) is the single source of truth for repo commands
(the root `package.json` has no `scripts`; each app's own `package.json` carries standard Electron `build` / `start`
scripts and depends on `@fluyt/cli`). Third-party dependency versions live in the `catalog` section of
[pnpm-workspace.yaml](pnpm-workspace.yaml); workspace manifests reference them as `catalog:` and internal packages
as `workspace:*` / `workspace:^`.

To go deeper: the instructions for agents are in [AGENTS.md](AGENTS.md); the architecture rationale is in
[docs/architecture.md](docs/architecture.md); version numbering is in [docs/version.md](docs/version.md).

## License

MIT, see [LICENSE](LICENSE).
