# Fluyt · 给代理的说明

顶层设计见 [docs/fluyt.md](docs/fluyt.md)：
`FluytApp := ElectronApp - Chromium - Node.js [+ FluytAppConfig]`。

fluyt（0.5 模型）是一个**共享 Electron 运行时**加一套**构建工具**：

- Windows 与 Linux（Debian 系列 / freedesktop 桌面）都支持；用户侧应用/数据统一落在 `~/.fluyt` 一棵树。
  Windows runtime 装在 `C:\Program Files`（所有用户）或 `%LocalAppData%\Programs`（当前用户）；Linux runtime 是系统级 `.deb`（`/opt/fluyt` + `/usr/bin/fluyt-runtime`）。
- 用户用自己习惯的 Electron 手脚架写标准 Electron 应用（自己的 main / preload / 渲染页 / 窗口外观），
  **不需要 fluyt SDK，也不需要改应用代码**；同一个应用目录既能直接 `electron <dir>` 跑，也能打包成 `.fluyt`。
- **Fluyt App 配置只有可选的 `fluyt.json`，且只允许 `platforms`**（`windows` / `macos` / `linux`；省略或 `null` 表示全平台）。
  应用身份来自自己的 `package.json`：`name` 是应用 id，`productName` 是显示名（缺省 `name`），`version`、`main`（缺省 `index.js`）。
- `fluyt build` 把一个**可运行的 Electron 应用目录**校验后打包成 `<out>/<id>-<version>.fluyt`：
  一个 zip，归档根下只有一个名为 `<id>/` 的文件夹（里面是应用目录内容）。没有投影清单，也没有 `.fluyt` 之外的包格式。
  安装就是解压到 `~/.fluyt/apps`，得到 `~/.fluyt/apps/<id>/`；手动解压也能用（只是没有快捷方式），打开 Fluyt Store 可重建快捷方式。
- **runtime 包携带 Fluyt Store 并随安装替换**：Windows 安装器（辅助向导，让用户选所有用户 `C:\Program Files` 或当前用户
  `%LocalAppData%\Programs`）每次安装/升级都把随包的 `fluyt-store` 覆盖进 `$PROFILE\.fluyt\apps\fluyt-store` 并建桌面 / 开始菜单快捷方式；
  Linux `.deb` 把 Store 种子放在 `/usr/share/fluyt/fluyt-store`，并用内容戳 `/usr/share/fluyt/fluyt-store.seed` 标记随包版本，
  `/usr/bin/fluyt-store` 启动包装器在戳变化后的首次启动把种子覆盖进当前用户的 `~/.fluyt/apps/fluyt-store/`
  （Store 自升级的版本在戳不变时保留；覆盖时保留 `data/fluyt-store`），并用 `/usr/share/applications/fluyt-fluyt-store.desktop`
  提供启动器。**其余应用由用户把 `.fluyt` 文件拖进 Fluyt Store 安装 / 覆盖升级，并在 Store 里卸载**；没有管理应用的命令行，
  没有独立的每应用安装器，也没有软件源 / tap。
- 装一次 runtime（也是 Electron），从应用快捷方式 / 启动器启动时由它从已安装的应用目录加载：校验 `package.json` + 可选 `fluyt.json`、
  把 `userData` 指到每个应用自己的数据目录、补上 Windows 任务栏身份 / Linux desktop name，然后把应用自己的 main 入口 import 进来。
- 没有 SDK、没有桥、没有宿主 DOM、没有 preload 注入、没有单实例转发；一个应用一次启动，一个应用一棵进程树。

这里只写"不照做就会做错"的事；架构理由见 [docs/architecture.md](docs/architecture.md)。

## 动手之前

1. **仓库级命令只走 justfile**。根 `package.json` 没有 `scripts`，别再往回加；`just` 不带参数列出全部配方。
   各 `src/apps/<id>/package.json` 是标准 Electron 项目，可以带自己的 `build` / `start` 脚本。
2. **删旧就删干净**：这是 0.5 的 clean-break 分支（`0.5.0-snapshot`），不保留兼容垫片、不再维护旧 SDK 时代的
   规格册 / 用例编号 / 应用清单。
3. 工作树里可能有别人正在改的东西。不是你这轮改的文件别动。
4. 系统级动作（装/卸、删 `~\.fluyt` 下的数据、重启 explorer 等）**只给命令让使用者执行**，别自己跑。

## 命令

```
just build-libs        编 @fluyt/contract 到 dist/（读契约的配方都先走这条）
just build-apps        构建 src/apps/* 到 dist-apps/<id>-<version>.fluyt（含 React 构建与纯 JS 打包）
just compile           编译 runtime（src/runtime/out/main/index.js，只有 main 一个目标）
just dev <app>         以开发模式跑应用（Vite dev server + Electron；app 是 src/apps/<id>，可省 fluyt- 前缀）
just start <id>        把 dist-apps/<id>-*.fluyt 解包到 dist-apps/.run/<id> 并用 runtime 跑（最接近装好后的形态）
just shot [id]         用 runtime 的 --shot 截一帧到 shots/<id>.png
just test              单测（vitest）
just typecheck         类型检查（tsconfig.node.json）
just check             typecheck + test
just build-store       构建 Fluyt Store（src/apps/fluyt-store/dist 与 dist-apps/fluyt-store-*.fluyt）
just build-runtime     构建 Fluyt Store 载荷并打 runtime 包（Windows NSIS / Linux .deb，输出 release/）后自检
just build             clean → build-runtime + build-apps（runtime 安装包 → release/，应用 → dist-apps/）
just verify-installer  出包自检
just publish           contract → cli 依次发 npm（先 build-libs）
just publish-missing   只把 npm 上还没有的版本推上去（发布 workflow 用，重复跑安全）
just site              本地预览官网（src/websites）
```

`just shot` / `just start` 都吃 `dist-apps/` 里的 `.fluyt`：改了应用代码先 `just build-apps`。
`just build-apps` 逐个调用 `@fluyt/cli build`；React 应用（main.tsx + main.ts + 可选 backend.ts，依赖 `@fluyt/app-kit`）
构建出 `src/apps/<id>/dist/`（可运行的 Electron 应用目录，`main` 指向 `dist/main.js`），再打包成
`dist-apps/<id>-<version>.fluyt`；不带 main.tsx 的纯 JS 应用校验后直接打包（没有运行时 `dependencies` 时剔除 `node_modules`）。
`.fluyt` 归档根下是单个 `<id>/` 文件夹，所以手动解压进 `~/.fluyt/apps` 就会得到 `~/.fluyt/apps/<id>/`。
`FLUYT_HOME=<dir>` 可以把整棵树换到别处（验证时用它，别踩使用者的 `~/.fluyt`）。

## 每个区都是一个包，方向不许反

```
src/shared/contract  @fluyt/contract  应用形状的唯一判据：清单字段、id 形状、platforms、路径安全、
                                       appProblems（从 package.json + 可选 fluyt.json 校验应用目录）
src/shared/app-kit   @fluyt/app-kit   内部共享的应用侧壳层（私有，非公开 SDK）：React 挂载、系统主题/语言、
                                       设置/对话框/后端进程 IPC 桥与 preload
src/shared/components @fluyt/components 内部共享组件库（Radix + Tailwind）
src/cli              @fluyt/cli       build（构建 React 应用 / 校验纯 JS 应用并打包成 .fluyt）与 dev
src/runtime          @fluyt/runtime   共享运行时：启动器（读 package.json + 可选 fluyt.json → 数据目录 → 身份 → import 应用 main）；
                                      安装包内嵌随包 Fluyt Store（Windows 安装器 / Linux .deb 包装器铺进或替换 apps/fluyt-store）
src/apps/<id>        显式 Electron 项目（package.json 声明 electron / @fluyt/cli / 依赖与 build、start 脚本）
                    纯 JS 应用（hello-world）源码就是可运行目录；React 应用由 @fluyt/cli build 构建到 dist/ 再打包
                    fluyt-store 是本地应用管理器（后端在 utilityProcess 里：拖入 .fluyt 解压校验安装、列已安装、启动/卸载、建快捷方式、自替换）
```

- **判据只有 contract 一份**：构建侧与运行侧、Store 调用同一批函数（`appProblems` / `fluytConfigProblems` /
  `isInsideAppPath`），不再"两侧各写一遍、用例钉相等"。
- runtime **不认识任何具体应用**，应用不依赖 runtime；runtime 进程不 import 应用（安装包只把构建好的
  `fluyt-store` 当作随包 Store 带上：Windows 安装器 / Linux `/usr/bin/fluyt-store` 包装器铺进或替换 `apps/fluyt-store`）。
- contract 与 cli 在 npm 发布线上（`@fluyt/cli` 的 bin 叫 `fluyt`）；runtime 是私有包，不进 npm。
- 版本号的规矩见 [docs/version.md](docs/version.md)：根 `package.json` 与 `src/runtime/package.json` 同步；
  contract 与 cli 两件同步；应用版本各自独立。
- 第三方依赖版本统一写在 `pnpm-workspace.yaml` 的 `catalog`，各包 `package.json` 用 `catalog:` 引用；
  仓内包互相引用用 `workspace:*`（发布包对 `@fluyt/contract` 用 `workspace:^`，`pnpm publish` 会改写）。

## 一个 fluyt 应用长什么样

就是**一个可运行的 Electron 应用目录**（`electron <dir>` 能直接拉起它）：

- `package.json`：`name`（= 应用 id，`^[a-z][a-z0-9-]{0,31}$`）、`productName`（显示名，缺省用 `name`）、
  `version`、`main`（入口，缺省 `index.js`）；生产需要的 `node_modules` 要在目录里。
- `icon.ico`：**可选**，放在应用目录根上就原样复用为 Windows 任务栏与快捷方式图标（多尺寸 16~256，构建期不转换格式）；
  不放也不影响打包、安装和运行。`icon.png` 是 Linux 桌面启动器的可选对应物（如 512×512），同样原样复用。
- 可选的 `fluyt.json`（应用目录根）：**只允许 `platforms`**（`windows` / `macos` / `linux`）；省略或 `null` 等于全平台。
  构建器把它原样放进 `.fluyt`，不生成、也不改写任何别的清单。
- 窗口、主题、语言、导航全由应用自己决定（自己 `new BrowserWindow`、自己画顶栏）。

构建器（`fluyt build`）只做几件事：用 contract 校验上面的形状、把应用目录打包成
`<out>/<id>-<version>.fluyt`（zip，归档根是单个 `<id>/` 文件夹）、原子写入（先写临时文件再换名）。
没有投影清单，没有运行期解压之外的东西；安装 `.fluyt` 就是解压到 `~/.fluyt/apps`。

仓内 React 应用源码目录的 `package.json` 声明 `main: "dist/main.js"` 与 `electron` / `@fluyt/cli` 依赖；
`just build-apps`（`fluyt build`）先构建出 `dist/` 这个可运行 Electron 应用目录，再打包成 `.fluyt`。
构建完成后在应用目录里 `electron .` 能直接拉起它；纯 JS 的 `hello-world` 不需要构建，源码目录本身就是可运行目录
（`fluyt build` 直接把它打包成 `dist-apps/hello-world-<version>.fluyt`）。

## 运行时启动一个已安装应用时做什么

1. 解析 argv：一个应用目录路径，可选 `--shot <png>`，其余参数传给应用；开发模式 `electron src/runtime <app-dir>`
   的前导 runtime 目录段丢弃。
2. 读应用目录根的 `package.json` 和可选 `fluyt.json`，用 contract 的 `appProblems` 校验；平台不匹配就明确报错退出。
3. `app.setName(name)`、`app.setPath('userData', ~/.fluyt/data/<id>)`（应用照常调 `app.getPath('userData')`）。
4. 目录根有 `icon.ico` 就展到 `~/.fluyt/icons/<id>.ico`，Linux 上目录根有 `icon.png` 就展到 `~/.fluyt/icons/<id>.png`
   （没有就跳过，并清掉旧副本）。
5. 用 `browser-window-created` 钩子给每个窗口 `setAppDetails`（AUMID `dev.xyzwp.fluyt.<id>`、relaunch
   命令为 `Fluyt Runtime.exe "<应用目录>"`、有 `icon.ico` 时带上图标），Windows 任务栏因此按应用分组；
   其他平台此处为空操作。
6. 解析应用自己的 `package.json` 的 `main`（同样禁止越出应用目录且必须存在），
   `process.argv` 改成 `[execPath, ...应用参数]`，Windows 设 AUMID、Linux 设 desktop name 为
   `fluyt-<id>.desktop`，然后 `await import(入口)`——之后就是应用自己的
   `whenReady` → `new BrowserWindow(...)`，与标准 Electron 完全一样。

注意：应用运行在 runtime 的 `app` 里，`app.getAppPath()` 指向 runtime；应用定位自己的文件要用 `__dirname`
（或 `import.meta.url`），不要用 `app.getAppPath()`。`--shot <png>` 会在第一个窗口加载完成后延迟 1.5s
截一帧并退出（只给 `just shot` / 验证用）。真机启动没有单实例转发、没有确认闸门。

## Fluyt Store 与应用分发

- **没有软件源 / tap 仓库，Store 也不在线上列应用或下载应用**。分发一个应用就是把 `fluyt build` 打出的
  `<id>-<version>.fluyt` 发给用户，用户把 `.fluyt` 拖进 Fluyt Store 窗口安装（覆盖已装版本即升级）。
  手动解压到 `~/.fluyt/apps/<id>/` 也能用，只是没有快捷方式，在 Store 点「创建快捷方式」即可。
- Runtime 安装包（Windows NSIS 安装器 / Linux 系统 `.deb`，`fluyt-runtime_<debian-version>_amd64.deb`，
  semver 预发布版本里的 `-` 在 Debian 版本里写成 `~`，如 `0.5.0-rc1` → `0.5.0~rc1`）发在 GitHub Release
  `runtime-v<version>`，已存在的 release 永不覆盖；应用 `.fluyt` 发在 `app-<id>-v<version>`，只是给用户下载后拖进 Store。
  升级 runtime 就是重新运行新版安装包（安装器 / `.deb` 包装器会同时用随包 Store 覆盖 `apps/fluyt-store`）；
  Store 自身不联网，不提供 runtime 升级入口。
- Linux `.deb` 里 runtime 在 `/opt/fluyt`，`/usr/bin/fluyt-runtime` 指向它，`/usr/bin/fluyt-store` 是按种子戳同步并启动 Store 的包装器，
  种子在 `/usr/share/fluyt/fluyt-store`（戳在 `/usr/share/fluyt/fluyt-store.seed`），系统启动器是 `/usr/share/applications/fluyt-fluyt-store.desktop`；
  每个用户的 apps/data 仍在 `~/.fluyt`。
- Store 后端方法：`inventory:list`（扫 `apps/*/package.json` + 可选 `fluyt.json` 与 `runtime.json` 版本标记）、
  `app:installFile`（拖入的本地 `.fluyt` → staging 解压带 zip-slip 防护 → 校验单个 `<id>/` 根文件夹、
  `package.json` + 可选 `fluyt.json` 与 `main` → 原子换入 `apps/<id>` → Windows 快捷方式 + HKCU 卸载项 / Linux `.desktop` 启动器）、
  `app:createShortcut`（给已安装应用重建快捷方式 / 启动器，手动解压的应用也靠它）、
  `app:uninstall`（删应用目录/快捷方式或 `.desktop` 启动器/Windows 注册表/`icons/<id>.ico|.png`，保留 `data/<id>`；不允许卸载 Store 自己）、
  `app:launch`（detached 起 runtime 可执行文件 + `"<appDir>"`；Windows 用当前 runtime 的 `process.execPath`，Linux 用 `/usr/bin/fluyt-runtime`）。
- **自升级**：把新版 `fluyt-store-<version>.fluyt` 拖进 Store 即触发，走 detached helper（Windows PowerShell / Linux bash）：
  等 Store 进程退出后交换 `apps/fluyt-store` 并重启；只有 Store 确实从已安装目录启动时才允许。helper 日志在
  `data/fluyt-store/cache/*.log`；staging 在 `~/.fluyt/staging/`。Linux 的 desktop 启动器写 `~/.local/share/applications`
  与桌面目录的 `fluyt-<id>.desktop`（`Exec` 为 `/usr/bin/fluyt-runtime "<appDir>"`，有 `icon.png` 时作 `Icon`；
  测试可用 `FLUYT_RUNTIME` 覆盖 runtime 路径）。
- Windows 快捷方式与 HKCU 卸载项口径：桌面 + 开始菜单 `.lnk` 指向 runtime 可执行文件并带 `"<appDir>"` 参数
  （有 `icon.ico` 时作图标）；Store 安装应用时写注册表键 `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\fluyt-<id>`。
  PowerShell 一律把参数写成 JSON spec 文件再 `-File`，不做字符串拼接。runtime 安装器的 `customInstall` 每次都用随包的
  Store 覆盖 `apps/fluyt-store` 并建桌面/开始菜单快捷方式（不写 Store 卸载项），`customUnInstall` 删掉快捷方式；`apps/fluyt-store` 与 `data/` 保留。
- 自升级流程需要在真机验证（本机不要替使用者跑安装器；验证用临时 `FLUYT_HOME`、
  临时 `HOME` / `XDG_*` 或临时 `USERPROFILE`/`APPDATA`）。

## 出包

- `just build-runtime`：清 `release/` → 构建 `src/apps/fluyt-store/dist` 载荷 → 编译 → Windows 走 electron-builder
  `--win nsis`；Linux 走 `electron-builder --linux dir` 再用 `code/make-deb.mjs` 以 `dpkg-deb` 组装 `.deb`
  （不依赖 fpm，落点精确）→ 自检并写 `.sha256`。产物是**共享 runtime + 随包 Fluyt Store**：
  Windows 是辅助向导 NSIS 安装器（首屏用两个单选目录让用户选，只有 `C:\Program Files` 或
  `%LocalAppData%\Programs` 两个固定落点，不支持自定义目录），把随包的 `$INSTDIR\fluyt-store` 移到
  `$PROFILE\.fluyt\apps\fluyt-store`（覆盖已有 Store）后建快捷方式（细节以 `src/runtime/electron-builder.yml` 与
  `src/runtime/build/installer.nsh` 为准）；Linux 是 `release/fluyt-runtime_<debian-version>_amd64.deb`
  （`/opt/fluyt` + `/usr/bin/fluyt-runtime` 符号链接 + `/usr/bin/fluyt-store` 种子同步包装器 + `/usr/share/fluyt/fluyt-store`
  种子与 `/usr/share/fluyt/fluyt-store.seed` 戳 + 桌面项与图标；静态资产在 `src/runtime/build/linux/`，`DEBIAN/control` 与 postinst/postrm 由 `code/make-deb.mjs` 生成）。
  已装好的 runtime 资源目录只含 `resources/app.asar`，不含任何应用；Linux 不再有 `~/.fluyt/runtime/` 与 `install.sh`。
- 不再有每应用安装器，也没有软件源 / tap（CLI 的 `installer` 命令、Store bootstrap 安装器都已移除）；
  除随 runtime 装好 / 同步的 Store 外，所有应用都由用户把 `.fluyt` 拖进 Store 安装。应用卸载只删应用目录与
  快捷方式/启动器，**`~/.fluyt/data/<id>` 保留**。
- `.github/workflows/release.yml`（手工 `workflow_dispatch`）：Windows + Linux 构建 matrix 先构建 `fluyt-store` 载荷
  再各出 runtime 包并上传 artifact；汇总 job 直接调用仓库脚本（runner 不装 `just`）：
  `code/publish-missing.mjs`（contract → cli，版本已在 npm 就跳过）→ `@fluyt/cli build` 全部应用到 `release/apps/`
  并补 `.sha256` → 用 `gh` 建 GitHub Release（draft → upload → publish；已存在 tag 跳过；runtime 资产是
  Windows `.exe` + Linux `.deb`，应用资产是 `release/apps/<id>-<version>.fluyt` + `.sha256`，tag 为
  `app-<id>-v<version>`）。没有 tap 同步，也不删旧 release。需要仓库 secret：`NPM_TOKEN`（npm 自动化 token）。
  建议在仓库设置里开启 Immutable Releases，锁死已发布资产。
- `.github/workflows/site.yml`（独立于 release）：push 到 `0.5.0` 且改动 `src/websites/**` 或手工 `workflow_dispatch` 时，
  把 `src/websites/` 静态文件（无构建步骤，加 `.nojekyll`）推到 `git@github.com:xyzwps/xyzwps.github.io.git` 的 `fluyt` 分支，
  由 GitHub Pages 提供官网。需要仓库 secret `SITE_DEPLOY_KEY`（在 `xyzwps/xyzwps.github.io` 上具有写权限的 deploy key 私钥）。
- `just publish-missing` 与 `just publish` 都按 npm registry 发；本地 `.npmrc` 指向私服时不要指望它直接发到
  npmjs，CI 里由 workflow 写 `~/.npmrc` 的 npmjs authToken。

## 本机事实

- Windows 侧 Shell 是 Git Bash + PowerShell 5.1，控制台默认 GBK；bash 双引号里 `$_` 会展开，要写 PowerShell
  就落成 `.ps1` 再 `-File`。Git Bash 的 MSYS 路径转换会破坏 NSIS 的 `/S`，静默安装走 `cmd //c "..."`。
- Linux 侧用 `bash`、`dpkg-deb`（打 `.deb` 用，Debian 自带；构建机需要）；用户侧落点仍在 `~/.fluyt` 与
  `~/.local/share/applications` / 桌面目录；只有 runtime `.deb` 需要一次管理员权限（`/opt/fluyt`、`/usr/bin`、
  `/usr/share`）。验证时用临时 `HOME`、`FLUYT_HOME`、`XDG_DATA_HOME`、`XDG_DESKTOP_DIR`，别碰使用者的真实目录，
  也别自己跑真实 dpkg。
- Electron / electron-builder 二进制走 npmmirror：机器本地 `.npmrc`（个人配置，不入库）里配了
  `electron_mirror` 与 `electron_builder_binaries_mirror`。registry 不在仓库里写死。
- 图标准则是**存进仓库的文件**，仓里没有转图标脚本；改了源图要自己在外部工具里重出多尺寸 `.ico`。
- 用户侧落点只有一棵树：`~\.fluyt`（Windows 与 Linux 都在同一棵树：`apps\<id>\`、`data\<id>\`、`icons\`、
  `staging\`、`logs\`、`runtime.json` 版本标记；Windows 的 runtime 由 NSIS 装在标准目录，Linux runtime 在系统
  `/opt/fluyt` + `/usr/bin/fluyt-runtime`），真源是 `src/runtime/main/paths.ts` 的 `fluytHome()`，`FLUYT_HOME` 可换家。
- `src/runtime/out/`、`dist-apps/`、`release/`、`shots/` 都不入库，根目录保持干净。
- 旧官网 `src/websites/` 与 `docs/` 里未改写的旧内容属于 0.4 时代，别拿它当 0.5 的契约。
