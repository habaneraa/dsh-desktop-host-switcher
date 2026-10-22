# dsh-desktop-host-switcher

在 Windows DSH Desktop 的左上角标题栏切换本机与 WSL Host。版本：`0.1.5`。

首次选择 WSL 时启动已安装的 Linux DSH Web，并在官方隔离容器中显示完整界面。两侧工作区、会话、账号和配置保持独立。

## 前置条件

- Windows DSH Desktop 提供 `browser.acquire/release`；当前基线为 `0.2.1-rc.2`。
- WSL 2 已安装 Linux Node.js 和 DSH，默认 shell 的交互式登录环境可以找到它们。
- Windows 能通过 localhost 转发访问 WSL 服务。

## 安装（Windows PowerShell）

在 Windows PowerShell 中安装到 **desktop profile**：

```powershell
$cli = "$env:LOCALAPPDATA\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd"
& $cli plugin --profile desktop add '\\wsl.localhost\Ubuntu-24.04\home\ff\dev\dsh-desktop-host-switcher\dist\dsh-desktop-host-switcher-0.1.5.tgz'
```

按实际发行版和包位置修改路径；若已将包复制到 Windows，也可使用相应的 `C:\...\包名.tgz` 路径。等待当前任务结束，再从托盘退出并重启 Desktop。

**本插件只安装在 Windows 侧，WSL 不需要安装本切换器。**

## 使用

1. 标题栏点击当前 Host 按钮，在“启动设置”中选择发行版、用户和 DSH 可执行文件；默认值通常即可。DSH 可执行文件默认填写 `dsh`；下方自动显示所选目标的安装版本或未安装提示，检查不会保存设置或启动 Host。检测到 DSH 且版本可用后，可打开“将 WSL host 设为默认”并保存；下次启动 Desktop 时会自动启动并显示 WSL Host。
2. 选择“WSL”。插件加载该用户的默认 shell profile / rc，再启动固定命令 `dsh web --no-open --host 127.0.0.1 --port 0`。
3. 在本机与 WSL 之间切换会保留页面、草稿和所属进程。
4. 修改目标或更新 WSL 插件前，先“停止 WSL Host”，再重新启动。

隐藏到托盘不会停止 Host；退出 Desktop、卸载切换器或明确停止时会回收所属实例。停止未确认完成时禁止启动下一实例。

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

构建、43 项测试及包检查通过。`0.1.5` 的标题栏按钮采用无边框风格，仅保留图标和当前 Host 名称，WSL 状态点移至菜单选项。启动设置默认填入 `dsh`，打开或修改设置时自动查询当前目标的安装版本；检测到 DSH 和可显示版本后，可将 WSL Host 设为默认并在下次启动时自动打开。找不到命令或检查失败时分别提示。

详细设计、认证边界和验收步骤见 [规格](docs/spec.md)、[验证记录](docs/validation.md)、[规范审查](docs/reference-audit.md)。MIT；来源见 [第三方声明](THIRD_PARTY_NOTICES.md)。
