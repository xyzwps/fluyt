# @fluyt/cli

Packages a standard Electron app into a `.fluyt` file (a zip with one root folder `<id>/`;
installing is simply unzipping into `~/.fluyt/apps`, done by Fluyt Store or by hand).

```
npx @fluyt/cli build [app-dir] [--out <dir>]
npx @fluyt/cli dev [app-dir]
```

- **`build`** is for our React app projects (main.tsx + main.ts + optional backend.ts, importing
  `@fluyt/app-kit`): it builds the renderer with Vite, bundles main/preload/backend with
  esbuild into `<app-dir>/dist` (a runnable Electron app directory), then packages that
  directory as `<out>/<id>-<version>.fluyt`. An app directory without `main.tsx` is validated
  and packaged as-is; if it declares no runtime `dependencies`, `node_modules` is left out of
  the package (`.git` is always left out).
- **`dev`** runs a React app project with a Vite dev server for the renderer (HMR), watched esbuild
  bundles for main/preload/backend and an Electron process pointed at the dev server (restarts on
  main/preload/backend rebuild). A plain Electron app directory without `main.tsx` is launched directly.
- **`id`** is the app's `package.json` `name` (`^[a-z][a-z0-9-]{0,31}$`); display name is
  `productName` (fallback `name`), version is `version`.
- **`icon.ico`** (Windows taskbar/shortcut) and **`icon.png`** (Linux desktop launcher) at the
  app directory root are optional — when present they are reused as-is, never converted; without
  them the build still succeeds.
- **`fluyt.json`** in the app directory is optional and only carries `{ "platforms": [...] }`
  (`windows` / `macos` / `linux`; omitted or `null` = all platforms). It is copied into the
  package as-is; the builder never rewrites it.
- Output of `build` is `<out>/<id>-<version>.fluyt`: a zip whose root contains a single folder
  `<id>/` holding the app directory contents, so unzipping the file into `~/.fluyt/apps` installs
  the app at `~/.fluyt/apps/<id>/`.
