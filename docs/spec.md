# dsh-desktop-host-switcher 实现规格

状态：实现规格。维护日期：2026-12-08。

## 目标

在 Windows DSH Desktop 中，通过左上角标题栏控件，在 Desktop 自带的本机界面与本机 WSL 内的完整 DSH Web 界面之间切换。用户自行在 WSL 安装和配置 DSH；插件只启动已安装的 DSH、取得随机端口的认证入口并显示页面。

包名：`dsh-desktop-host-switcher`。目标为 Windows DeepSeek Harness Desktop；当前 DSH 契约基线为 `0.2.3-alpha.3`，客户端使用宿主提供的 React 19。容器 API 最初参考 `0.2.0-rc.2`，目标版 Desktop 的真实容器与原生标题栏仍需实机验收。版本、依据与验证范围见 [维护审查](reference-audit.md)。

## 实现边界

当前 Desktop 的 Host 地址、Cookie 和请求转发由 Electron 主进程持有，没有普通插件可调用的 Host 更换接口。本版使用官方 `window.dshDesktop.browser.acquire/release` 隔离容器显示完整 WSL Web UI；切换的是两个独立前端的可见性，不重绑原 Desktop UI 的连接。

控件注册到官方 `shell.overlay`，客户端依赖布局包。一个共用按钮位于 Windows 标题栏，侧栏展开时排列为“侧栏开关、Host、应用、编辑”，收起时插入新建会话按钮，排列为“侧栏开关、新建会话、Host、应用、编辑”，不再保留空位。采用无边框透明按钮，保留本机显示器／WSL 终端图标和当前 Host 名称；不显示下拉箭头，WSL 实例状态点放在菜单的 WSL 选项内。菜单根据自身按钮的位置向下展开；按钮、菜单及 WSL 页面使用组件自身的 manual popover 进入浏览器 top layer。WSL 页面从标题栏下缘开始，不再额外占用切换栏；本机界面保持挂载。焦点边界由插件自身组件处理。

样式只在 Windows 主文档存在本插件时生效：展开侧栏时 Host 起点为 `48px`、菜单起点为 `128px`；`data-sidebar-collapsed=true` 时分别为 `84px` 和 `164px`。Host、打开的下拉面板和原生菜单容器以 120ms 的 left 过渡同步移动；减少动态效果时取消过渡。下拉面板的横向位置由 CSS 共享同一变量，并在窄窗口内保持边缘留白。规则随组件卸载移除，恢复上游原有菜单起点；不查询、搬移或改写菜单 shadow DOM、宿主列及其他插件节点。该几何依赖当前 Desktop 实现，升级后需复核。

选中非 Desktop Host 时，组件通过自身 `data-host` 属性使外层 Desktop 侧栏开关和新会话按钮隐藏，Host 起点为 `12px`、菜单起点为 `92px`，不保留空位。隐藏依据是 Windows 主文档中的 `data-sidebar-toggle` 标记及 `*_newSession` 按钮；新会话按钮匹配已安装侧栏 CSS Module 的逻辑类名后缀。该标记与类名依赖当前 Desktop 实现，升级需复核。CSS 不跨越 webview 文档，WSL 页面内自己的导航不受影响。切回本机或卸载组件即恢复原控件，保留 Desktop 的侧栏收起状态。此规则按选中 Host 生效，启动和错误状态也保持隐藏。

客户端声明 `immediately: true`，确保没有额外入口点击时也会激活侧栏控件。样式作为组件自己的 React 节点挂载，卸载即移除。包导出双语 `meta.title`、`meta.description` 和原创 SVG 图标；外层控件通过 DSH locale 服务及主题别名渲染，不改变 WSL 页面的语言或主题。

插件不安装或升级 DSH、Node、npm、WSL 发行版或其他插件；两侧 DSH 的持久配置、凭据、主题、会话和工作区保持独立。所属 WSL 子进程通过临时 overlay 加载一个实例身份验证路由；临时文件以仅所选 Linux 用户可读的权限保存，随该进程的受控退出回收。插件自身的发行版、用户和启动命令偏好单独保存。

## 前置条件

- Windows DSH Desktop 提供官方浏览器容器接口。
- WSL 2 中已经安装 Linux Node.js 和 DSH，并完成模型账号等配置。
- 所选 Linux 用户默认 shell（Bash / Zsh）的交互式登录环境可以找到 `node` 和 `dsh`；也可为 DSH 设置绝对可执行文件路径。
- Windows 可以通过已有的 localhost 转发访问 WSL 监听的 `127.0.0.1`。插件不修改网络设置。

## 用户流程

1. Desktop 启动时默认显示本机；启动设置中打开“启动时使用 WSL”后，下一次打开 Desktop 会自动启动并显示 WSL Host。
2. 左上角标题栏显示当前 Host 按钮，本机和 WSL 使用同一位置；展开后可以选择本机或 WSL，查看状态和修改启动偏好。
3. 首次选择 WSL 时，按保存的发行版、Linux 用户启动已安装的 DSH：

   ```text
   wsl.exe [--distribution <distro>] [--user <user>] --cd ~ --exec /bin/sh -c <固定引导脚本>
   ```

   固定引导脚本通过 `getent passwd` 读取所选用户的默认 shell，以 `-ilc` 加载交互式登录环境，支持 rc 中的 nvm 等 PATH 初始化。Windows 端只收集存在的 Explorer、PowerShell 目录，以及 Windows PATH 或标准安装位置中存在的 VS Code CLI；在 profile 初始化后用 `wslpath -u` 转换，发行版内目录存在时追加到此进程 PATH，保留原有 Linux PATH 的优先级。profile 的 stdout 转向诊断通道，独立保留监督进程的 stdout 协议及 stdin EOF 清理。随后启动一个很小的 Linux Node 监督进程，由其以参数数组执行：

   ```text
   dsh --profile web --patch <临时身份验证-overlay> --no-open --host 127.0.0.1 --port 0
   ```

4. Linux 监督进程为本次启动生成独立的 256-bit 随机密钥与随机精确路由，将密钥嵌入 `0600` 的临时 Host 插件；父目录权限为 `0700`。该插件通过官方 `webServer.register` 注册匿名 GET 路由，只对规范的 256-bit nonce 返回 HMAC-SHA256，并要求响应禁用缓存。监督进程从 DSH 输出识别原生认证入口，检查 URL 为 `http://127.0.0.1:<非零端口>/?token=...` 且恰有一个 token，再通过私有 stdout 协议一次性返回入口与验证材料。Windows 使用每次重新生成的 nonce 校验响应，验证期间仅发送 nonce，身份验证成功后才允许容器取得认证 URL。普通错误端口上的 404、401、重定向、伪造或重放响应均不能使实例进入运行状态。同用户权限的恶意程序与透明转发属于宿主信任边界，见 [安全边界](../SECURITY.md)。
5. 前端申请官方 lease/partition，先挂载 `about:blank#<lease>`，初始化完成后加载认证入口。登录 Cookie 由该隔离容器保存。
6. 切换到本机后，WSL 页面和进程继续存在。再次选择 WSL 复用同一页面与进程，保留该页面自己的草稿和预览状态。
7. 用户可以明确停止本插件启动的 WSL Host。退出 Desktop Host或卸载插件时同样回收它。不接管用户在其他终端启动的 DSH。

弹出框分为环境选择、进程状态和启动设置三个区域。本机与 WSL 纵向排列，每个选项仅显示一行，选中的环境沿用保存按钮的主题强调色并在最右侧显示勾选标记。运行状态和停止操作位于启动设置上方；可折叠的启动设置位于面板底部，不显示目标副标题。长说明通过支持悬停和键盘聚焦的 tooltip 展示；设置标题的帮助提示包含运行时保留当前 Host 的说明。设置展开后按行对齐字段；收起或暂时关闭菜单保留草稿，“取消”丢弃草稿，保存后收起并反馈结果。

切换本机与 WSL 时，仅在标题栏下方显示 16px 模糊淡出过渡，持续 300ms；不拦截输入、不重载已有页面。快速反向切换或卸载时取消上一动画，系统启用减少动态效果时跳过动画。

## 配置

首版只管理一个 WSL 目标、一个所属实例。

| 字段 | 默认 | 含义 |
|---|---|---|
| `distro` | 空 | WSL 默认发行版；界面可列出发行版并选择 |
| `user` | 空 | 所选发行版默认 Linux 用户 |
| `command` | `dsh` | Linux DSH 可执行文件名或绝对路径，不接受附加参数 |
| `defaultHost` | `false` | 已检查到当前 DSH 可执行文件及版本后可启用；下一次 Desktop 启动时自动选择并启动 WSL Host |

启动设置中的可执行文件默认实际填入 `dsh`；清空后离开输入框或保存时也使用 `dsh`。打开设置、修改发行版／用户／命令时，等待 400ms 后自动向 `installation` 查询当前草稿；仅执行所选用户交互式登录环境下的 `<command> --version`，不保存草稿、不启动 Host。只有当前草稿检测到 DSH 且返回非空版本号时，才允许启用 `defaultHost`；已启用时始终允许关闭，保存按钮会一并持久化该设置。不存在命令时返回未安装状态；WSL、Node.js、非零退出或超时等检查失败单独提示。切换目标、关闭菜单或卸载时丢弃旧响应，避免旧版本覆盖当前检查结果。

偏好保存于当前 Windows DSH profile 下的 `dsh-desktop-host-switcher/settings.json`；没有 profileContext 时使用当前 DSH_HOME 下的插件专有目录。所有运行阶段均可编辑并保存偏好；每次启动在初始化完成后、等待引导代码和互操作目录前固定本次目标，保存不重启或改变当前实例，新目标在下次启动时生效。`status.activeSettings` 返回当前实例的目标，用于判断当前偏好是否尚未应用，并在收起设置时显示生效时机。启动子进程不继承 Windows 的 DSH_HOME；Linux 登录 shell 自己设置的 DSH_HOME 保留。

## 状态与并发

后端状态：`idle → starting → running → stopping → idle`，失败进入 `error`。

- 并发启动合并为同一个操作，不重复启动进程。
- 后端拥有启动操作；页面刷新或切回本机不取消启动。
- 启动期间停止会取消等待并关闭所属进程；迟到的 ready 事件不能恢复已停止实例。
- 启动、停止及保存设置后，客户端丢弃操作前的状态请求；旧菜单请求不能将新实例或新设置覆盖回旧状态。停止与保存完成后重新查询权威状态，不采用可能迟到的操作响应快照，避免并发保存/停止恢复旧实例或旧设置。运行中保存后继续观察进程状态，并保留运行和页面连接错误。
- 非预期退出清除认证入口并报告脱敏错误；不自动重启 Host。
- 页面加载失败保留本机入口；重试只重新连接现有实例，不自动重放业务操作。
- 正常停止先请求 Linux 监督进程终止 DSH 进程组；超时升级为强制终止。
- 强制终止后继续限时等待启动进程退出；仍无法确认时保留所属实例及 `stopping` 状态，禁止新启动，允许再次停止及保存下次启动的设置；保存不会清除停止错误。确认退出后才能回到 `idle`。
- 监督进程在父管道 EOF 时执行同样的清理，避免仅杀死 wsl.exe 后残留 DSH。

## 认证与接口

只注册精确的 DSH 已认证 `/api/dsh-desktop-host-switcher/*` 路由，经官方 `connection.rpc.call('/api', ...)` 调用。

| 接口 | 内容 |
|---|---|
| `status` | 公开运行状态、非敏感偏好、实例标识和脱敏错误 |
| `distros` | 读取 WSL 发行版列表，不启动 Linux DSH |
| `configure` | 保存插件自身偏好 |
| `installation` | 按传入草稿设置查询 WSL DSH 安装版本，仅执行 `--version` |
| `start` | 按保存偏好开始启动，立即返回状态 |
| `open` | 返回当前所属实例的认证入口，仅供隔离容器加载 |
| `stop` | 停止当前所属实例 |

认证 URL/token 只保留在所属后端进程内存中，并在每次容器挂载时临时取得、传给容器加载。前端页面状态只存实例标识，槽位卸载重挂时可重新获取入口，不依赖已消费的 token。官方容器没有写 Cookie 的接口，因此 token 仍会经过前端内存；不宣称凭据完全不进入 renderer。状态、偏好、日志、浏览器存储和包中不保存 token 或 Cookie，不读取/复制 Linux 模型账号文件。错误输出必须移除认证参数。

启动入口限制在所属实例的精确 origin；检测到主页面跨 origin 导航或服务端重定向时停止并释放容器，外部 HTTP(S)链接交给外部浏览器。Renderer 导航事件是异步通知，不能保证在外部请求发生前拦截，不将其作为网络隔离边界。任何失败不关闭 Desktop 强制的 sandbox、contextIsolation 或 webSecurity，不使用 executeJavaScript 控制内部 DSH。

## WSL 侧依赖

WSL 侧由独立安装的 DSH 提供完整 Web UI、文件接口、预览和系统打开功能。插件补充所属进程查找 Windows 工具的环境；Windows 文件关联与 WSL 路径打开能力取决于所用 DSH 版本和系统环境。Office 预览依赖 WSL DSH 自身的转换能力。原生 Desktop 目录选择器等 preload 功能由外层宿主提供。

原 DSH 的目录应用列表在 Linux 下仍选择 `xdg-open`。独立插件 `dsh-wsl-directory-opener` 通过官方槽位与 Session API 提供 Explorer 单按钮；切换器不再分发 DSH 后端源码补丁。

## 源码结构

```text
src/index.mjs          Cordis 宿主入口与生命周期
src/routes.mjs         精确认证 RPC 路由
src/launcher.mjs       单实例启动、状态、停止和偏好持久化
src/wsl-supervisor.cjs Linux 固定命令监督、stdout 解析和 EOF 清理
src/urls.mjs           认证入口验证及脱敏
src/client.jsx         官方 slot 注册及 React 界面
src/client-model.mjs   本机/WSL 选择与状态观察
src/desktop-view.mjs   官方容器的创建、加载和释放
src/client.css         插件自有组件样式
src/locale.mjs         外层控件的语言资源
locale/*.json          双语元数据和文案
icon.svg               原创插件图标
scripts/build.mjs      客户端构建
test/                  生命周期、认证边界及隔离容器验证
```

## 验收

- 构建、语法检查、自动测试和 npm 包内容检查通过。
- 启动命令固定为原生 DSH Web、loopback、自动端口、不打开浏览器。
- 启动合并、启动失败、端口不可达、启动中停止、异常退出、EOF 清理均有行为测试。
- 配置及 status 中没有认证入口；错误输出不泄露 token。
- 容器测试覆盖先 about:blank 初始化、延迟 lease 释放、外部导航限制、切换复用和卸载释放。
- UI 测试覆盖本机入口始终可用、启动/失败/停止状态、独立页面不做主题或会话同步。
- 用实际 Windows Desktop 与 WSL 做最终联调时，需单独记录所用版本和结果；模拟容器测试不冒充真实 Electron 验收。

## 参考

- 相邻项目 `dsh-wsl-native` 的 Desktop 容器技术；该项目为 MIT 许可，保留第三方声明。
- 上游固定源码：`deepseek-ai/deepseek-harness@639ed015397290b3745d163aafe02ffee4aa3f84` 的 `apps/desktop/src/browser-guests.ts`、`preload-app.ts`、`packages/client/ui-layout/src/client/index.ts`。
- 当前运行安装随附的 `dsh-doc`、升级索引、Connection 源码及 Sidebar 结构；具体依据与版本见 [维护审查](reference-audit.md)。
