# 本机插件参考规范自查

日期：2026-10-21。修订版本：0.1.1。

参考目录：`C:\Users\fanfu\Documents\deepseek-harness\default-workspace\.dsh-plugin-reference`。参考包版本为 `0.2.1-rc.2`。

## 依据

读取了 `dsh-agent-preset/skills/cordis-plugin-development/SKILL.md` 及其 `host-plugin.md`、`ui-plugin.md`、`practices.md`、`user-actions.md`、`verification.md`，并对照 decoration 模板的 manifest / patch 与 Host / Client runner 文档。

参考目录不包含在线 Cordis Inspect 服务，也未包含所有包的 built lib 或模板 client.js。当前只能做文档、源码和分发检查，不能声称已在运行中的 Desktop 查询到 API 或验证过注册和显示。用户已明确将真实验收留给自己，本轮没有安装或启动真实 DSH。

## 发现与处理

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

`shell.overlay` 用于用户要求的窗口级切换控件和完整 WSL 页面，属于明确的浮层需求。webview 是用户选择的独立 DSH Host 客户端，不是插件自己提供的管理 HTML 页；外层控件仍由槽位中的 React 渲染。

本插件不增加模型工具。Host 切换属于视图交互，启动/停止和目标设置是用户对本机运行环境的直接管理，认证入口也仅供所属容器使用；本轮不扩展为 agent 可调用的跨系统执行能力。

启动参数、偏好文件和认证路由保持原有范围。插件不修改 profile 的 package.json / cordis.patch.yml，不复制模型账号，不管理第三方插件，也没有执行安装流程。

## Git 与验证

新项目已初始化独立 Git 仓库，分支为 `codex/initial-release`。先记录 0.1.0 初始实现，再分别提交生命周期修复、展示规范修复和自查记录，均使用 Conventional Commits。原相邻项目没有变更；未配置远程或推送。

最终构建、测试及包内容检查结果见 `validation.md` 与交付目录 `dist/verification.json`。实际插件安装、运行中 slot 查询、英中文元数据/图标显示、明暗主题与真实 Desktop / WSL 交互仍待用户验证。
