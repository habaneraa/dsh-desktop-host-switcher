# 维护审查

日期：2026-12-14。当前行为见 [实现规格](spec.md)。

## 0.3.0 正式版（2026-12-14）

- 维护者确认候选版已在 DSH 安装实测。正式版将 npm 包名与模块加载标识迁移至 `@habaneraa/dsh-desktop-host-switcher`，沿用原设置目录和 RPC 路径。
- 迁移后在 Linux Node.js `24.19.0`、DSH `0.3.0-rc.1` 下通过 60 项自动测试、1 项真实 DSH 集成测试和分发包检查。npm 依赖审计报告为零漏洞。
- [正式包](https://www.npmjs.com/package/@habaneraa/dsh-desktop-host-switcher/v/0.3.0) 由维护者账号通过 npm CLI 发布。按包名从官方源下载的压缩包与测试包逐字节一致，Host 入口及 Client 加载检查通过。旧无作用域包已撤销。
- [发布提交的 GitHub CI](https://github.com/habaneraa/dsh-desktop-host-switcher/actions/runs/49317298764) 通过。已配置 npm Trusted Publishing，后续正式版按[发布检查](../CONTRIBUTING.md#发布检查)推送版本标签。

## 0.3.0-rc.2 验证记录（2026-12-13）

- Linux DSH Runtime、Windows Desktop 及其内置 CLI 均为 `0.3.0-rc.1`。`engines.dsh` 改为 `>=0.3.0-rc.1`，按 DSH 包含预发布版的规则验证了当前 RC、正式版、后续次版本和主版本的匹配结果。
- 核对升级索引 `v0.2.3-alpha.3`、`v0.2.3-alpha.4` 和 `v0.3.0-alpha.1`。插件使用 `shell.overlay` 和浏览器容器；未使用变更涉及的原生文件操作、Desktop 更新通道、会话面板、Agent、模型、工具执行或消息撤回接口。核对了目标版的预加载桥、官方浏览器容器参数与侧栏标记。
- Linux Node.js `24.19.0` 通过 60 项行为测试及 1 项真实 DSH 集成测试。Windows Node.js `26.14.0` 通过 `wsl.exe` 启动 Ubuntu-24.04 中使用临时 `DSH_HOME` 的真实 DSH，发行版枚举、版本检测、localhost 转发、实例 HMAC 验证和停止均通过。Electron 实际页面、标题栏布局和主题仍需交互验收。

## 0.3.0-rc.1 历史记录（2026-12-08）

### 版本与依据

- 当前运行中的 Linux DSH：`0.2.3-alpha.3`，由 Runtime `getVersion` 与安装包 manifest 双重确认。
- 使用本次安装随附的 `dsh-doc`、Host/UI 插件规范、版本范围规则与升级指南；插件最低 DSH 版本设为 `0.2.3-alpha.3`。
- 本机 Windows Desktop 安装包：`0.2.2-rc.5`、Electron `44.7.0`，由 Electron 的 ASAR-aware 运行时读取安装包确认。它早于本次目标版本；本轮保持用户安装与 profile 原状。
- 初始测试运行于 Linux Node.js `24.19.0`。随后从 Node.js 官方来源取得独立 `24.22.3` 运行时，核对官方 SHA-256 后，完整重跑行为测试、真实 DSH 集成和打包检查，均通过；全局 Node 环境保持原状。插件的 Node 范围为 `^22.19.0 || >=24.0.0`；当前 DSH manifest 自身要求 `^24.22.3 || >=26.13.1`。使用者应同时满足两者要求。CI 选择 Node.js 24、26 分支的最新可用版本，远程 CI 尚待推送触发。

### 契约核对

| 表面 | 依据及结论 |
|---|---|
| Host 生命周期 | `apply` 注册的启动器清理与路由释放由 `ctx.effect` 管理 |
| Connection | 运行时 inspect 确认 `connection.fetch.register` 支持精确 POST 路由及异步 disposer；使用 Connection 的认证入口 |
| RPC envelope | 当前 `dsh-client-connection` 源码确认 `rpc.call('/api', method, payload)` 原样传入 payload；本插件的自定义 Fetch route 按该 envelope 回应。Typert Remote 的 `{args}` 约定属于另一层契约 |
| Client 模块 | Client 保持 `immediately: true`，注入 connection、layout、locale；React 从宿主模块表取得 |
| React 19 | 按 `v0.2.3-alpha.2/react-19-client-runtime` 更新测试依赖为 `19.3.1`；`inert` 使用布尔属性，并测试切换后移除／恢复 |
| 模块元信息 | 核对 `v0.2.2-rc.2/client-module-metadata`；本插件把 CSS 作为字符串交给 React 节点，随槽位卸载清理，factory 只返回导出 |
| Sidebar 结构 | 当前 Sidebar 使用 `data-sidebar-toggle`；修复旧版 Windows `data-window-drag` 关系选择器，并以当前 DOM fixture 验证隐藏与恢复 |
| Slot 结构 | 核对 hoc/list item root 升级说明；本插件注册 `shell.overlay`，自有节点保持自身层级 |
| 菜单 | 核对 CSS anchored menu 迁移说明；本插件使用自有 fixed/popover 面板，未引用已移除的 Menu 矩形回调。原生 Desktop 菜单消费 `--dsh-windows-menu-start` 的行为仍需目标版实机验收 |
| 展示资源 | 包导出中英文 locale 与原创 SVG 图标；分发检查验证实际包中的资源、入口和许可文件 |

升级索引中涉及会话、模型、CUA、工具、调度和第三方连接器的变更与本插件当前调用表面无交集，未引入相应迁移。

### 本轮修复与发布流程

- 两个启动 URL 解析器统一要求恰好一个非空 token。集成测试让监督进程先收到重复 token URL，再收到有效 URL，确认只接收后者。
- 使用本次启动的临时官方 Cordis overlay 注册匿名实例证明路由，在 Windows 校验 nonce/HMAC 后才提供登录入口；替换原先仅检查 HTTP 可达性的判断。临时目录和插件文件分别限制为 `0700` 与 `0600`，受控退出后回收。
- 修复 React 19 `inert` 类型和当前 Sidebar 选择器的兼容性问题。
- 测试依赖 `ws` 从 `8.22.0` 更新至 `8.23.1`；完整 npm 依赖审计报告为零漏洞。生产包自身保持零外部运行依赖。
- 锁文件的 tarball 地址统一为 npm 官方 registry，保留完整性校验。
- `test:package` 每次创建当前源码的临时分发包，避免沿用旧的 dist 包造成假通过；覆盖 prepack、Host ESM 入口、Client loader、manifest、图标、locale 与许可文件。
- 新增 Node.js 24 / 26 CI，检查测试、真实打包与已提交 Client 产物的一致性。
- 实际 CLI 验证确认 launcher 参数应为 `dsh --profile web --patch <overlay> --no-open --host 127.0.0.1 --port 0`，使临时 overlay 由外层 launcher 消费。
- 审查未发现可确认的未使用源码模块、导出或独立死代码。监督进程经 `node -e` 传入 WSL，其解析与脱敏实现因此保持自包含。

### 验证范围

本轮行为测试覆盖启动合并、取消、退出、进程组回收、偏好持久化、RPC 路由、凭据脱敏、容器生命周期、迟到响应、页面复用、React 19 和 Windows 导航控件选择器。包检查验证真实 npm 分发内容。

最终本地完整测试为 **57 项通过、零跳过**，在 Node.js `24.19.0` 和 `24.22.3` 上均通过。身份验证回归覆盖真实前一挑战响应的重放、伪造／超长／非 ASCII 响应、请求与正文超时、取消及重复 ready 帧；停止、EOF、崩溃和验证失败路径均检查临时目录回收。普通停止还核对模拟 DSH 的正常退出码，避免由夹具异常退出掩盖清理问题。

另以隔离的临时 `DSH_HOME` 启动真实 `0.2.3-alpha.3` CLI，通过项目当前 HostLauncher 与监督进程验证生成的 overlay、实例 nonce/HMAC、进入 running、停止回到 idle 和子进程退出；临时 profile 已回收。该过程已保留为 `npm run test:integration`，在 Node.js `24.22.3` 下通过 **1 项真实集成测试**。该验证运行在 Linux，Windows localhost 转发与 Electron 实机验收保持独立。

目标版 Windows Desktop 的安装、实时 slot 注册、官方浏览器容器、原生菜单几何、实际 localhost 转发及英中文／明暗主题显示属于 [发布实机检查](../CONTRIBUTING.md#发布检查)。本轮源码检查与模拟测试的结果按各自范围记录。
