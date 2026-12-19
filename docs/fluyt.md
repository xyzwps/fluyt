# Fluyt

## Electron App

When you package an Electron App, it bundles Chromium and Node.js in addition to the app's own logic, which makes a typical Electron App package huge. We intend to solve this problem with Fluyt.

## Fluyt

### Fluyt App

We define a Fluyt App like this:

```
FluytApp := ElectronApp - Chromium - Node.js [+ FluytAppConfig]
```

A Fluyt App only needs to carry the app's own logic! It can optionally carry a Fluyt App Config — rest assured, it is very simple.

### Fluyt App Config

Currently, the Fluyt App Config lives in `fluyt.json`, defined as follows:

```ts
type FluytConfig = {
    /**
     * Omitted or null means all platforms are supported; otherwise only the platforms in the list are supported.
     */
    platforms? : ('windows' | 'macos' | 'linux' )[]
}
```

### Developing a Fluyt App

Since a Fluyt App is essentially a valid Electron App, you can use the full electronjs toolchain while developing it.

Converting an Electron App into a Fluyt App is simple: in the Electron App project, run `npm i -D @fluyt/cli`, then run Fluyt's packaging tool and you get a Fluyt App package.

### Fluyt App Package

A Fluyt App package is a `.fluyt` file. It is a zip file; we use a dedicated file extension to mark it as a Fluyt package.

That is simple. So how do you publish, install and run it?

### Publish a Fluyt App

There are two ways to publish:

1. Update the app's information in the fluyt-tap repository
2. Send the `.fluyt` file directly to users

### Install a Fluyt App

There are two ways to install:

1. Install from the app list in Fluyt Store
2. Drag a `.fluyt` file into Fluyt Store to install it

In short, Fluyt Apps are installed through Fluyt Store. Apps installed through Fluyt Store get desktop shortcuts (called differently on macOS and Linux; for simplicity we uniformly call them shortcuts here).

All Fluyt Apps are installed under `~/.fluyt/apps`. Installation is simply unzipping the `.fluyt` file. That's it. So if you want, you can also install manually by unzipping a `.fluyt` file into `~/.fluyt/apps`. Apps installed this way do not get a desktop shortcut automatically. Don't worry, though: you can open Fluyt Store to recreate the app's shortcut.

#### What Is Fluyt Store?

It is the Fluyt App that manages other Fluyt Apps. We do not provide a command-line way to manage Fluyt Apps.

### Run a Fluyt App

We want a Fluyt App to behave like an ordinary app. So just start it from the Fluyt App's desktop shortcut.

### Fluyt Runtime

Before running a Fluyt App, Fluyt Runtime must be installed. Installing Fluyt Runtime also installs Fluyt Store.

Fluyt Runtime's responsibility is to let Fluyt Apps run on the user's machine just like Electron Apps.

The installers we provide for Fluyt Runtime:

- Windows: a `.exe` installer; it installs under `C:\Program Files` (for all users) or `%LocalAppData%\Programs` (for the current user)
- Linux: a `.deb` package, installed with the `dpkg` command
- macOS: TODO: macOS support is not done yet, to be determined
