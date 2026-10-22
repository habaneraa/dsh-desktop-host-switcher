# dsh-desktop-host-switcher

在 Windows DSH Desktop 的左上角标题栏切换本机 DSH 与 WSL DSH。

首次选择 WSL 时启动已安装的 `dsh web`，并在桌面端显示完整界面。两侧工作区、会话、账号和配置保持独立，本插件不会影响 Windows 与 WSL 两侧的任何 DSH 数据。

![](docs/preview.png)

## 本插件所依赖的环境说明

- Windows DSH Desktop 提供 `browser.acquire/release`；当前基线为 `0.2.1-rc.2`。
- WSL 2 已安装 Linux Node.js 和 DSH，默认 Bash / Zsh 的交互式登录环境可以找到它们。
- Windows 能通过 localhost 转发访问 WSL 服务。

## 安装（Windows PowerShell）

在 Windows PowerShell 中安装到 **desktop profile**：

```powershell
$cli = "$env:LOCALAPPDATA\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd"
& $cli plugin --profile desktop add '\\wsl.localhost\Ubuntu-24.04\home\ff\dev\dsh-desktop-host-switcher\dist\dsh-desktop-host-switcher-0.2.0.tgz'
```

按实际发行版和包位置修改路径；若已将包复制到 Windows，也可使用相应的 `C:\...\包名.tgz` 路径。等待当前任务结束，再从托盘退出并重启 Desktop。

本插件只安装在 Windows 侧，WSL 不需要安装本切换器。

## Windows 文件打开

自 `0.1.4` 起，仅为所属 DSH 进程补充已验证的 Explorer、PowerShell 和 VS Code CLI 目录，支持 `appendWindowsPath=false`。不修改 WSL 配置、shell profile 或系统文件关联，Linux 命令仍优先。

WSL 页面的独立 Explorer 目录按钮由新插件 `dsh-wsl-directory-opener` 提供，需在 WSL Bash 中安装；步骤见 `~/dev/dsh-wsl-directory-opener/README.md`。

插件不安装或升级运行时，不同步账号，也不提供跨系统文件桥。完整 Desktop 原生能力不会自动传入 WSL Web 容器。

## 开发与验证

```bash
npm ci
npm run build
npm run check
npm test
npm pack --pack-destination dist
npm run test:package
```

