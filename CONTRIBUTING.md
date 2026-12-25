# 贡献与发布检查

## 本地验证

完整测试在 Linux / WSL 中运行，需要 Node.js、npm 和 Zsh。监督进程的测试实际启动 Linux 子进程，并验证进程组回收、登录 shell、参数引用和 EOF 清理。

```bash
npm ci
npm test
npm run test:package
npm audit --registry=https://registry.npmjs.org
git diff --exit-code -- lib/client.js
```

`test:package` 运行构建与语法检查，再为当前源码创建临时 npm 包，验证 Host 入口、Client module loader、资源及许可文件。也可用 `npm run test:package -- /absolute/path/to/package.tgz` 检查已有包。

`lib/client.js` 是随仓库分发的构建产物，修改客户端后应执行 `npm run build` 并一并提交。React 由 DSH 的模块表提供；测试所用 React 主版本须与支持的 DSH 一致。

已在 Linux / WSL 安装兼容版本 DSH 时，可额外执行真实 CLI 集成检查：

```bash
npm run test:integration
# 指定其他 CLI 可执行文件：
DSH_TEST_CLI=/absolute/path/to/dsh npm run test:integration
```

该检查使用临时 `DSH_HOME`，运行真实监督进程、DSH CLI、生成的 overlay 和 HMAC 验证，再停止所属进程并回收临时 profile。它绕过 Windows/WSL 传输层；Windows localhost 转发仍需实机检查。

CI 在 Node.js 24、26 的 Linux 环境中执行上述测试、打包检查及构建产物一致性检查。修改插件契约时，先读取运行版本的 dsh-doc 与升级指南，核对 `engines.dsh`、注入依赖和官方 API。

## 修改约定

- 为可复现问题补充回归测试；保持入口、启动器、监督进程、路由、客户端状态和容器视图的职责边界。
- 所有 Cordis 注册与外部资源都应有对应的卸载清理。
- 诊断、断言与截图中使用测试凭据；错误消息保持脱敏。
- 独立修改使用单一职责的 Conventional Commits。
- 第三方代码保留来源、版权与许可。现有参考许可继续保留。

## 发布检查

自动检查通过后，使用满足版本范围的真实 Windows Desktop 与 WSL 环境验证以下项目，并记录两侧 DSH、Node.js、Desktop/Electron、Windows 与 WSL 版本：

- 安装包能够加载 Host/Client，插件管理器中中英文标题、描述和图标正常显示。
- 标题栏在侧栏展开、收起与 WSL 模式下位置正确，应用／编辑菜单可操作；窄窗口、明暗主题与减少动态效果正常。
- 首次启动、自动启动、切回本机、再次进入 WSL、停止及重试均可用，页面草稿保持。
- 保存运行中的启动偏好仅影响下次启动；缺少命令、启动失败、localhost 不通均有可理解的反馈。
- 页面刷新、禁用插件与退出 Desktop 后，所属资源和子进程按预期回收。
- 隔离容器的登录、外部链接和跨 origin 导航符合安全边界；测试记录与截图中清除 token。

模拟容器与 jsdom 测试验证组件行为；实际 Electron 容器、Windows localhost 转发和原生菜单布局由上述实机检查验收。

生成分发包：

```bash
npm pack
npm run test:package -- ./habaneraa-dsh-desktop-host-switcher-<version>.tgz
```

核对 README、实现规格、维护审查与变更日志后再标记版本、创建 tag 和发布。推送、发布、修改用户 profile 与升级用户 Desktop 由维护者明确执行。

正式版由 `.github/workflows/publish.yml` 发布。npm Trusted Publisher 选择 GitHub Actions，仓库为 `habaneraa/dsh-desktop-host-switcher`，工作流文件名为 `publish.yml`，Environment 留空，允许 `npm publish`。推送 `vX.Y.Z` 标签、发布正式 Release 或在 Actions 手动运行时选择该标签，均可触发发布。标签必须与包版本一致。工作流按标签串行测试、打包，通过 OIDC 将验证过的压缩包发布到 `latest`，已发布的版本会跳过上传。
