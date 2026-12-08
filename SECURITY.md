# 安全边界

本插件面向受信任的个人 Windows / WSL 2 开发环境。Windows 与所选 WSL 用户、Linux 登录 shell 配置及 DSH 可执行文件均属于信任范围。

## 运行范围

- 插件通过精确、已认证的 Connection Fetch 路由管理自己的启动偏好与所属进程。
- DSH Web 固定监听 WSL `127.0.0.1` 的动态端口；进程退出、停止或插件卸载时回收所属进程组。
- 发行版、用户及可执行文件均有输入校验。可执行文件通过参数数组启动，启动设置仅接受可执行文件名或 Linux 绝对路径。
- 登录 URL 仅接受精确 loopback origin、根路径与一个非空 `token` 参数。URL 和 token 经所属子进程的私有管道进入 Host 内存，容器加载时短暂进入 renderer；状态、偏好和诊断保持脱敏。
- Desktop 官方容器持有独立 partition 与 Cookie；插件保留 Electron 的 sandbox、contextIsolation 和 webSecurity。

## 限制

- Renderer 的导航事件在请求之后到达。检测到主页面跨 origin 导航或重定向时释放容器；这项检查提供导航约束，请求前的网络隔离需由 Electron 宿主提供。
- 本机同用户权限的恶意程序、被修改的 shell / DSH、管理员权限及透明网络转发属于宿主系统的安全范围。
- 插件启动的 Host 使用 WSL 自己的 DSH 配置与账号；安装、升级及模型授权由用户管理。

## 报告问题

请提供受影响版本、复现步骤与脱敏日志。涉及凭据泄漏或可利用漏洞时，优先使用仓库的私密漏洞报告入口（如已启用）；公开 issue 中仅说明问题类别和联系请求。请保留凭据、账号文件、Cookie 和真实认证 URL 的私密性。
