# dsh-desktop-host-switcher

在 Windows DSH Desktop 侧栏底部切换本机与 WSL Host。首次选择 WSL 时自动启动你已经安装的 Linux DSH Web，使用随机端口并自动进入认证页面。

版本：`0.1.3`。已对照本机 `0.2.1-rc.2` 插件参考规范自查，原始容器接口参考 DSH `0.2.0-rc.2`；真实 Desktop / WSL 验收留待用户测试，见 [验证记录](docs/validation.md)和[参考规范自查](docs/reference-audit.md)。

插件通过 Desktop 官方隔离 webview 加载完整的 WSL Web UI。两边各自保留工作区、会话、配置、账号和主题。它不重新绑定原 Desktop UI 的 Host，不合并两边列表。

## 前置条件

- Windows DSH Desktop，提供 `window.dshDesktop.browser.acquire/release` 接口。
- 已安装 WSL 2；发行版内有 Linux Node.js 和 DSH，并已完成自己的配置。
- WSL 用户的默认 shell（Bash / Zsh）交互式登录环境可以找到 `node`；`dsh` 也应可用，或者在插件中填写 DSH 可执行文件的 Linux 绝对路径。
- Windows 能通过已有的 localhost 转发访问 WSL Web 服务。

**WSL 侧不用安装本插件。** 插件不会安装或升级任何运行时、DSH 或第三方插件，也不会继承 Windows 的账号或配置。

## 安装

将 `dist/dsh-desktop-host-switcher-0.1.3.tgz` 安装到 Desktop profile。PowerShell 示例：

```powershell
$cli = "$env:LOCALAPPDATA\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd"
& $cli plugin --profile desktop add 'C:\Downloads\dsh-desktop-host-switcher-0.1.3.tgz'
```

也可以直接使用本开发目录的 WSL UNC 路径：

```powershell
& $cli plugin --profile desktop add '\\wsl.localhost\Ubuntu-24.04\home\ff\dev\dsh-desktop-host-switcher\dist\dsh-desktop-host-switcher-0.1.3.tgz'
```

若 Desktop 已经运行，等待当前任务结束，再从托盘退出并重新打开以加载插件。无需安装到 WSL 的 DSH。

## 使用

1. 侧栏底部点击 **本机**（侧栏收起时为显示器图标），选择 **启动设置**。
2. 默认使用 WSL 默认发行版、默认用户和 `dsh`。需要时选择发行版、填写 Linux 用户及 DSH 可执行文件绝对路径，保存。
3. 选择 **WSL**。插件执行固定的 `dsh web --no-open --host 127.0.0.1 --port 0`，就绪后显示完整 WSL 界面。
4. WSL 页面顶部的独立切换栏中仍可选择 **本机**。切换保留两个页面和 WSL 进程，草稿与预览分别保留。
5. 菜单中的 **停止 WSL Host** 会停止本插件启动的实例。更换发行版、用户或启动命令前先停止实例。

默认不随 Desktop 启动 WSL。插件只管理自己启动的一个实例，不接管其他终端中的 DSH。启动失败不会自动反复重启；页面失败时可以返回本机或重新连接。

停止超时后会强制终止启动进程，并继续等待退出确认；若仍无法确认，保留“正在停止”状态，禁止启动新实例或更改设置，用户可再次停止。

点击窗口关闭按钮若只是隐藏到托盘，Host 会继续运行。从托盘退出 Desktop、停止 Desktop Host 或卸载插件时，所属 WSL 进程才会被清理。

## 文件预览和本机打开

WSL 页面使用它自己的文件读取和预览功能。文本、代码、图片、PDF 等无需增加跨系统文件桥；Office 预览依赖 WSL DSH 自身的转换能力。

适配版本的 DSH 原生文件打开功能已包含 WSL 路径到 Windows 路径的转换及 Explorer 调用；这仍取决于 WSL 互操作和目标应用对该路径的支持。

容器内是 Web UI，Desktop 顶层专有的目录选择器、快捷键、下载等原生能力不会自动全部传入。切换插件不为这些能力另行建立桥接。

## 凭据和生命周期

DSH 原生认证入口由启动进程输出，后端只在内存中持有；打开容器时临时传给前端。状态接口、偏好文件和日志不保存认证 token。容器的 HttpOnly Cookie 由官方隔离 partition 管理。插件不读取模型账号文件。

启动入口严格校验为所属 loopback 地址。检测到主页面离开该 origin（包括服务端重定向）时，插件释放容器；页面内的外部链接交给外部浏览器。Renderer 导航事件是异步通知，这属于页面异常处理，不能保证在外部网络请求发生前拦截。

Windows 的 DSH_HOME 不传给启动命令；Linux 登录环境独立设置的 DSH_HOME 保留。偏好仅保存到当前 Windows profile 的 `dsh-desktop-host-switcher/settings.json`，内容为 `distro`、`user`、`command`。

启动时读取所选 Linux 用户的默认 shell，以交互式登录模式加载其 profile / rc（例如 `.zshrc` 中的 nvm），再执行一个小型 Linux Node 监督进程。监督进程负责以固定参数启动 DSH、解析认证入口和回收进程组。父管道 EOF 也会触发清理。系统崩溃或强制断电不属于可保证清理的正常生命周期。

## 开发

```sh
npm ci
npm run build
npm run check
npm test
npm run test:ui
npm pack --pack-destination dist
```

`npm test` 包含实际 Linux 监督进程与模拟 DSH 的生命周期测试，当前在 Linux / WSL 开发环境运行。它不会启动真实 DSH 或调用模型。

`npm run test:ui` 只运行 React 控件行为单测，不作为已安装界面的视觉验收。插件的中英文文案跟随外层 Desktop 的语言，颜色使用宿主主题别名；这些设置不传入 WSL 页面。

- [Spec](docs/spec.md)
- [验证记录及手工测试步骤](docs/validation.md)
- [第三方声明](THIRD_PARTY_NOTICES.md)

MIT 许可证。
