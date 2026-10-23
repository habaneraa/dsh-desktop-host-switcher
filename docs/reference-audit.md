# 本机插件参考规范自查

历史审查记录（2026-10-22，始于 0.1.5）。旧版验证记录和打包报告已清理，可通过 Git 历史查阅；当前行为与已知风险见 [实现规格](spec.md)。

参考目录：`C:\Users\fanfu\Documents\deepseek-harness\default-workspace\.dsh-plugin-reference`。参考包版本为 `0.2.1-rc.2`。

## 依据

读取了 `dsh-agent-preset/skills/cordis-plugin-development/SKILL.md` 及其 `host-plugin.md`、`ui-plugin.md`、`practices.md`、`user-actions.md`、`verification.md`，并对照 decoration 模板的 manifest / patch 与 Host / Client runner 文档。

参考目录不包含在线 Cordis Inspect 服务，也未包含所有包的 built lib 或模板 client.js。当前只能做文档、源码和分发检查，不能声称已在运行中的 Desktop 查询到 API 或验证过注册和显示。自动验证与人工验收分开记录；用户已反馈安装后的基本使用正常，最新 UI 微调仍需复测。

## 0.1.1 自查发现与处理

| 项目 | 发现 | 处理 |
|---|---|---|
| Client 激活 | 缺少模板中的 `immediately: true`，右上角入口不能依赖延迟激活 | manifest 显式声明即时激活 |
| 容器重挂 | 认证 URL 首次加载后被清空，槽位重挂可能无法再加载 | 视图状态只存 instanceId，每次容器挂载临时取得入口，校验实例身份 |
| 异步卸载 | 认证或 lease 在卸载后才返回 | 丢弃迟到认证；迟到 lease 立即释放 |
| 宿主 DOM | 首版改写相邻列的 inert 和 overlay z-index | 使用组件自身的 manual popover top layer 与焦点边界，不查询或改写宿主节点 |
| 样式生命周期 | 首版手动向 document.head 插入样式 | 样式作为自身 React 子节点，随槽位卸载移除 |
| 插件展示资源 | 缺少双语 meta 与图标 | 导出 en/zh JSON 和原创 SVG；验证实际 tgz 中包含这些资源 |
| UI 语言 | 控件文案直接写中文 | 声明 locale 依赖并注册 namespace，通过槽位的 t 渲染；Host 返回的诊断作为数据展示 |
| 主题 | 存在字面颜色及错误的 text/bg-l1 别名 | 控件只使用已核对的 --dsw-alias-* 颜色；图标属于原创 artwork，可保留固定配色 |
| 模块边界 | React 从宿主模块表取得；未 require DSH UI 内部包 | 保持该方式，工厂本身不创建 DOM、计时器或监听器 |
| 验证边界 | 独立模拟页面不能证明真实插件可见 | 移除演示页面工具；保留行为单测，真实显示与注册检查明确待用户验收 |

## 保留的范围

当前入口使用 `shell.overlay`，两个 Host 共用标题栏内的固定按钮；按钮、菜单及完整 WSL 页面使用组件自身的 top layer 浮层，WSL 页面避开原生标题栏。唯一宿主样式调整是插件挂载时为“应用／编辑”预留菜单起点，卸载恢复。webview 是用户选择的独立 DSH Host 客户端，不是插件自己提供的管理 HTML 页；外层控件仍由槽位中的 React 渲染。

本插件不增加模型工具。Host 切换属于视图交互，启动/停止和目标设置是用户对本机运行环境的直接管理，认证入口也仅供所属容器使用；本轮不扩展为 agent 可调用的跨系统执行能力。

启动参数、偏好文件和认证路由保持原有范围。插件不修改 profile 的 package.json / cordis.patch.yml，不复制模型账号，不管理第三方插件，也没有执行安装流程。

## 0.1.2 后续审查与修复

重新对照上述规范与项目规格，并运行既有检查后，补充了以下修复和行为回归测试：

| 问题 | 最小修复 |
|---|---|
| 菜单旧状态请求与首次启动并发，客户端复用旧 `idle` 响应，误报未运行且停止观察 | 操作后失效旧状态请求，启动后取得新状态；旧请求完成不清除新请求的合并标记 |
| 保存设置后，迟到的状态响应恢复旧设置 | 保存成功后同样失效旧请求 |
| 停止超时只发送 kill 就返回空闲，可能尚未退出就启动下一实例 | 强制终止后继续限时等待 close；未确认则保留所属实例与停止状态，允许重试 |
| 跨 origin 的服务端重定向只在导航完成后检查 | 同时观察主文档重定向通知并释放容器；子帧事件不误关闭整个页面 |
| 容器初始化在取得 lease 后抛错，lease 留到组件卸载才释放 | 初始化异常立即释放已取得的资源 |

导航检查的范围也已修正文档：Electron webview 的 renderer 事件不能取消导航，检测后关闭容器不能被表述为请求前的严格 origin 隔离。依据为 [Electron webview 事件文档](https://www.electronjs.org/docs/latest/api/webview-tag#event-will-navigate)及项目已引用的[固定版本 Desktop 容器实现](https://github.com/deepseek-ai/deepseek-harness/blob/639ed015397290b3745d163aafe02ffee4aa3f84/apps/desktop/src/browser-guests.ts)。本版不为此增加自定义 preload、网络代理或 Electron 主进程桥。

结构继续保留入口、路由、启动器、Linux 监督进程、客户端状态及视图几个职责。没有引入通用状态框架、多个目标管理、运行时安装、账号同步、文件桥或额外的 agent 执行工具。

## 0.1.3 实测反馈修复

用户反馈了启动时 `bash: line 1: exec: node: not found` 和右上角控件重叠。核对本机配置发现，默认 shell 为 Zsh，nvm 初始化位于 `.zshrc`，原固定 `bash -lc` 无法加载该环境。现改为读取所选 Linux 用户的默认 shell，以交互式登录模式初始化后启动监督进程；不增加 Node 路径设置或运行时搜索功能。

本机入口从浮动右上角改为侧栏的 `sidebar.footer.action`，客户端依赖相应的 sidebar 包；该槽位的 `wide` 属性控制完整按钮与收起时的图标。菜单只读取自身按钮的几何位置，在按钮上方展开；WSL 模式在专属顶部栏内布局切换按钮。两项选择增加明确间隔，错误信息独立分区，保留页面复用及自身焦点边界。槽位依据是[固定源码的 sidebar contract](https://github.com/deepseek-ai/deepseek-harness/blob/639ed015397290b3745d163aafe02ffee4aa3f84/packages/client/ui-sidebar/src/client/contract/slots.ts)；未将源码核对或组件单测作为已安装界面的视觉证明。

## 0.1.4 Windows 原生打开环境修复

调查确认本机 `/etc/wsl.conf` 设置 `appendWindowsPath=false`；原生文件关联查询抛出 `spawn powershell.exe ENOENT`。在只补充必要目录的测试子进程中，原生查询恢复 Typora（默认）、VS Code 等应用。目录列表的 Linux `xdg-open` 与 Windows Explorer 则是另一个上游适配问题。

插件仅在 Windows 端验证、收集必需的工具目录，在所选 Linux 用户的交互式 profile 初始化后转换并追加到所属 DSH 进程 PATH。没有整体继承 Windows PATH，也没有改写 WSL 配置、shell profile、系统文件关联或已安装 DSH。参数通过现有 shell 引用边界传递；回归测试验证路径中的引号和命令替换字符不被执行，Linux Node 保持优先级。

目录 Explorer 已由独立插件 `~/dev/dsh-wsl-directory-opener` 提供。按用户要求移除旧后端补丁、附带测试、包清单及检查脚本中的相关引用；保留插件正常加载所需的 `cordis.patch.yml`。

用户反馈基本使用正常。本版继续移除菜单阴影，并为底部启用按钮增加主题 hover 背景和文字反馈，禁用按钮保持原样。

## 0.1.5 标题栏入口

对照公开源码 `639ed015397290b3745d163aafe02ffee4aa3f84` 的 `ui-layout`、`ui-sidebar`、`preload-menu.ts`，并读取本机 `app.asar` 中实际的布局、侧栏与 preload 分发代码。本机安装包标注版本 `0.2.1-rc.2`、构建 `332895e0f7c9d4dbfb29729f5eb367fa263ff986`；该构建号的公开原始源码请求返回 404，因此关键几何以已安装代码为准，没有将公开参考提交视为相同构建。

Windows 侧栏按钮由固定定位绘制；`shell.leading` 仅供 macOS 收起状态，不能用于本需求。现将入口依赖和注册迁至 `shell.overlay`，保留截图认可的按钮样式，以 SVG 修正箭头垂直居中。Host 位置固定，菜单起点通过组件自带且带存在条件的 CSS 规则让位，未修改安装包、菜单 DOM、Electron preload 或后端逻辑。移除 WSL 额外顶部栏，保留 guest 和进程复用。浏览器布局与自动测试通过，真实 Desktop 需安装后复测。

本轮构建并打包 `0.1.5`。

## 0.1.5 按钮简化、安装检查与默认 Host

用户反馈 `0.1.5` 可用、未发现 bug。按最新截图将标题栏按钮改为与左侧控件一致的无边框透明样式，移除箭头和标题栏状态点，WSL 状态点放入菜单选项；按钮改为 72×28px，菜单起点随之缩至 164px。

启动设置实际填入默认 `dsh`。新增精确认证的 `installation` 路由，复用启动器的参数校验和 WSL 用户交互式登录 shell，仅以参数数组执行 `--version`。检查当前草稿，不写配置、不启动 Host；400ms 防抖并丢弃过时结果。检测到 DSH 和可显示版本后可设置 WSL Host 为默认，客户端在下次启动时自动启动并显示 WSL。单测验证版本、未安装、执行失败及 shell 引用边界。真实 Windows Node → WSL 返回 `0.2.1-rc.2`，不存在命令返回未安装，Host 状态和偏好保持不变。本轮构建 `0.1.5`。

## Git 与验证

新项目已初始化独立 Git 仓库，分支为 `codex/initial-release`。先记录 0.1.0 初始实现，再分别提交生命周期修复、展示规范修复和自查记录，均使用 Conventional Commits。原相邻项目没有变更；未配置远程或推送。

当时的构建、测试及包内容检查结果保存在 Git 历史中。实际插件安装、运行中 slot 查询、英中文元数据/图标显示、明暗主题与真实 Desktop / WSL 交互仍待用户验证。

## 0.1.7 标题栏位置随侧栏调整

按用户确认的顺序紧凑排列：展开为“侧栏开关、Host、应用、编辑”，收起为“侧栏开关、新建会话、Host、应用、编辑”。通过已有 `data-sidebar-collapsed=true` 标记设置共享位置变量，菜单起点随 Host 平移 36px；插件样式仅为原生菜单容器补充相同的 left 过渡，不访问或改写 shadow DOM。侧栏开关与原生新会话按钮保持上游实现，卸载后撤销位置和动画规则。下拉面板同样由 CSS 定位，保留窄窗口留白和减少动态效果支持。当时的验证记录可通过 Git 历史查阅。

## 0.1.8 外层导航与当前 Host 对应

重新核对 `SidebarRoot.tsx`、侧栏分发 CSS 和 `Tooltip.tsx`：侧栏开关是 `data-window-drag` 行的直接按钮，新会话是后续同级按钮；Tooltip 克隆原按钮，不增加包裹节点。组件提供当前 Host 属性，通过仅在本插件挂载且选中非本机时生效的 CSS 隐藏这两处 Desktop 操作，同时收紧标题栏起点。没有改动 Desktop 侧栏状态、事件处理器、安装包或 WSL 页面文档；回本机和卸载时自动恢复。该适配依赖已核对的 DOM 结构及 CSS Module 逻辑后缀，升级需复核。当时的验证记录可通过 Git 历史查阅。

## 0.1.9 WSL 页面外部点击关闭菜单

菜单改用浏览器 `popover="auto"` 处理轻触关闭，并在原生关闭事件到达时同步 React 展开状态；另监听外层窗口失焦，覆盖独立 Electron WebView guest 把焦点移出宿主页面的情况。原有宿主页面外部点击及 Escape 处理保留。真实 Desktop 内的 WebView 点击需用户安装后复测。
