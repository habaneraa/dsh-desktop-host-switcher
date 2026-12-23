# @habaneraa/dsh-desktop-host-switcher

在 Windows DSH Desktop 的左上角标题栏切换本机 DSH 与 WSL DSH 界面。

当前正式版：`0.3.1`。

Windows 与 WSL 两个实例可以同时运行，各自保留工作区、会话和配置。插件管理自身的启动偏好与所属 WSL 进程；切回本机后，WSL 页面和进程继续运行。

## 工作原理

![一个桌面入口，两套独立 DSH：本机与 WSL 可同时运行，WSL 使用单独安装的 DSH 启动 dsh web，两侧配置与会话数据相互独立](docs/architecture.svg)

WSL 内需单独安装 Linux Node.js 和 DSH。首次选择 WSL 时，插件通过所选 Linux 用户的交互式登录 shell 启动 `dsh web`，再使用 Desktop 官方 `browser.acquire/release` 隔离容器显示完整页面。

![Host 切换菜单](docs/preview.png)

## 环境与兼容性

- Windows DSH Desktop 提供 `browser.acquire/release` 浏览器容器。插件在 DSH 0.3 和 0.4 中均通过 `data-platform="win32"` 识别 Windows，避免在共用标题栏标记的 Linux Desktop 上显示入口。
- DSH 版本范围为 `>=0.3.0-rc.1`，无版本上限。后续预发布版、正式版和新主版本均可通过版本检查。已验证的 DSH 版本为 `0.3.0-rc.1`，后续版本仍需提供下述容器和启动接口。客户端测试使用 React `19.3.1`。
- WSL 2 中已安装 Linux Node.js 和同一兼容范围的 DSH，Bash / Zsh 的交互式登录环境可以找到它们；也可在启动设置中填写 DSH 的绝对可执行文件路径。
- Windows 可通过 localhost 转发访问 WSL 服务。
- Node.js 需同时满足所用 DSH 的运行要求与本插件的 `engines.node`。具体版本及实机验收范围见 [维护审查](docs/reference-audit.md)。

当前版本已通过自动测试和维护者的 DSH 安装实测。详细检查项见 [贡献与发布检查](CONTRIBUTING.md)。

## 安装

插件安装在 Windows 侧的 `desktop` profile 中；WSL 侧只需安装 DSH。

在 Windows DSH 的插件管理器中输入 [npm 包名](https://www.npmjs.com/package/@habaneraa/dsh-desktop-host-switcher)：

```text
@habaneraa/dsh-desktop-host-switcher
```

也可使用 Windows Desktop 内置的 CLI，在 PowerShell 中执行：

```powershell
$cli = "$env:LOCALAPPDATA\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd"
& $cli plugin --profile desktop add '@habaneraa/dsh-desktop-host-switcher'
```

本地构建后，将生成的 `.tgz` 路径传给同一命令：

```powershell
& $cli plugin --profile desktop add ./habaneraa-dsh-desktop-host-switcher-0.3.1.tgz
```

自定义安装位置需相应调整 `$cli`。`desktop` 是 Electron 专用 profile，使用 Desktop 自带的 CLI 管理。

## 使用

1. 点击标题栏 Host 按钮，选择 WSL。
2. 在启动设置中选择发行版、Linux 用户和 DSH 可执行文件。版本检查通过后，可启用启动时使用 WSL。
3. 切换回本机可保留 WSL 页面；菜单中的停止操作用于结束本插件启动的 WSL Host。
4. 运行中保存设置会影响下次启动，当前实例保持原目标。

WSL 页面中的独立 Explorer 目录按钮由 `dsh-wsl-directory-opener` 提供。

## 开发与验证

在 Linux / WSL 环境中安装 Node.js 和 Zsh 后执行：

```bash
npm ci
npm test
npm run test:package
```

`test:package` 自动构建、检查语法、打包当前源码并验证包内容；临时包会自动清理。生成可分发的包：

```bash
npm pack
```

详见 [实现规格](docs/spec.md)、[贡献与发布检查](CONTRIBUTING.md)及 [安全边界](SECURITY.md)。

## 许可证

[MIT](LICENSE)，参考项目声明见 [第三方声明](THIRD_PARTY_NOTICES.md)。
