# @fluyt/contract

The fluyt shape contract: one implementation of "what a fluyt app looks like", called by
the builder (`@fluyt/cli`), the runtime (`@fluyt/runtime`) and Fluyt Store:

- the builder validates an Electron app directory and packages it as a `.fluyt` zip (single
  `<id>/` root folder);
- the runtime validates the unpacked app at launch and refuses entries that escape the app
  directory;
- Fluyt Store validates manually dropped `.fluyt` files with the same functions.

A fluyt app is a standard Electron app (no SDK): a runnable app directory plus an optional
`fluyt.json` at its root. Its identity comes from its own `package.json`:

- id = `name` (`^[a-z][a-z0-9-]{0,31}$`), display name = `productName` (fallback `name`),
  version = `version`, entry = `main` (default `index.js`);
- `fluyt.json` may only contain `platforms?: ('windows' | 'macos' | 'linux')[]`;
  omitted or `null` means every platform;
- `icon.ico` at the app directory root is optional: when present it is the Windows shell icon
  (taskbar + shortcut, read from disk as-is). `icon.png` is the optional Linux desktop icon
  counterpart.

`appProblems`, `isInsideAppPath`, `FLUYT_CONFIG_NAME` and the platform helpers are the shared
judgement for builder, runtime and Store.
