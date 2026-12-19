# @fluyt/contract

The fluyt shape contract: one implementation of "what a fluyt app looks like", called by
the builder (`@fluyt/cli`), the runtime (`@fluyt/runtime`) and Fluyt Store:

- the builder validates an Electron app directory and packages it as a `.fluyt` zip (single
  `<id>/` root folder);
- the runtime validates the unpacked app at launch and refuses entries that escape the app
  directory;
- Fluyt Store validates both tap downloads and manually dropped `.fluyt` files with the same
  functions.

A fluyt app is a standard Electron app (no SDK): a runnable app directory plus an optional
`fluyt.json` at its root. Its identity comes from its own `package.json`:

- id = `name` (`^[a-z][a-z0-9-]{0,31}$`), display name = `productName` (fallback `name`),
  version = `version`, entry = `main` (default `index.js`);
- `fluyt.json` may only contain `platforms?: ('windows' | 'macos' | 'linux')[]`;
  omitted or `null` means every platform;
- `icon.ico` at the app directory root is optional: when present it is the Windows shell icon
  (taskbar + shortcut, read from disk as-is). `icon.png` is the optional Linux desktop icon
  counterpart.

## The tap (software source)

The tap is a git repository; Fluyt Store reads a local clone of it and release tooling
writes it. Two files plus an icon folder:

- `apps.json` — JSON array of app entries:

```json
[
  {
    "id": "my-app",
    "name": "My App",
    "description": "…",
    "version": "1.0.0",
    "platforms": ["windows"],
    "icon": "icons/my-app.ico",
    "url": "https://github.com/xyzwps/fluyt/releases/download/app-my-app-v1.0.0/my-app-1.0.0.fluyt",
    "sha256": "<64 lowercase hex>",
    "size": 123456
  }
]
```

- `runtime.json` — the runtime release entry:

```json
{
  "version": "0.5.0",
  "assets": {
    "windows": {
      "url": "https://github.com/xyzwps/fluyt/releases/download/runtime-v0.5.0/fluyt-runtime-Setup-0.5.0-x64.exe",
      "sha256": "<64 lowercase hex>",
      "size": 12345678
    },
    "linux": {
      "url": "https://github.com/xyzwps/fluyt/releases/download/runtime-v0.5.0/fluyt-runtime_0.5.0_amd64.deb",
      "sha256": "<64 lowercase hex>",
      "size": 12345678
    }
  }
}
```

`assets` is keyed by platform (`windows` / `macos` / `linux`); at least one platform asset is
required, and a platform without an asset is simply not served there. `runtimeAssetFor(entry,
platform)` returns that platform's asset or `null`.

`appProblems`, `tapAppsProblems`, `tapRuntimeProblems`, `tapEntryMatchProblems` (unpacked app
vs its entry), `runtimeAssetFor` and `compareVersions` are the shared judgement for builder,
publisher, runtime and Store.
