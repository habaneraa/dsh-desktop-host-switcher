import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { launchUrl, redact, settingsOf } from './urls.mjs';

const quote = text => "'" + text.replaceAll("'", "'\\''") + "'";
const cancelled = () => new Error('WSL Host 启动已取消。');
const versionProbe = `const { execFileSync } = require('node:child_process');
const { command } = JSON.parse(Buffer.from(process.argv[1], 'base64').toString());
try {
  const version = execFileSync(command, ['--version'], { encoding: 'utf8', timeout: 10000, maxBuffer: 16384, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  if (!version) throw new Error('Empty version');
  process.stdout.write(JSON.stringify({ installed: true, version }));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  process.stdout.write(JSON.stringify({ installed: false, version: null }));
}`;
export function wslExecutable() {
  return process.env.SystemRoot ? path.win32.join(process.env.SystemRoot, 'System32', 'wsl.exe') : 'wsl.exe';
}
export async function windowsInteropDirectories(environment = process.env,
  isFile = async file => (await fs.stat(file).catch(() => null))?.isFile() === true) {
  const directories = [];
  if (environment.SystemRoot) {
    for (const [directory, executable] of [
      [environment.SystemRoot, 'explorer.exe'],
      [path.win32.join(environment.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0'), 'powershell.exe'],
    ]) if (await isFile(path.win32.join(directory, executable))) directories.push(directory);
  }
  const codeDirectories = [
    ...(environment.Path || environment.PATH || '').split(';').map(directory => directory.trim().replace(/^"(.*)"$/, '$1')).filter(Boolean),
    ...(environment.LOCALAPPDATA ? [path.win32.join(environment.LOCALAPPDATA, 'Programs', 'Microsoft VS Code', 'bin')] : []),
    ...(environment.ProgramFiles ? [path.win32.join(environment.ProgramFiles, 'Microsoft VS Code', 'bin')] : []),
  ];
  for (const directory of new Set(codeDirectories)) {
    if (await isFile(path.win32.join(directory, 'code'))) { directories.push(directory); break; }
  }
  return [...new Set(directories)];
}
export function wslArguments(settings, source, windowsDirectories = []) {
  const payload = Buffer.from(JSON.stringify({ command: settings.command })).toString('base64');
  const interop = windowsDirectories.length ? `for dsh_windows_path in ${windowsDirectories.map(quote).join(' ')}; do if dsh_interop_path=$(wslpath -u "$dsh_windows_path") && [ -d "$dsh_interop_path" ]; then export PATH="$PATH:$dsh_interop_path"; fi; done; ` : '';
  const inner = `${interop}exec node -e ${quote(source)} ${quote(payload)} 1>&3 3>&-`;
  // 登录配置可能向 stdout 写入内容；先改送 stderr，再保留 stdout 供父进程读取启动协议。
  const bootstrap = `exec 3>&1; exec 1>&2; login_shell=$(getent passwd "$(id -u)" | cut -d: -f7); exec "$login_shell" -ilc ${quote(inner)}`;
  return [...(settings.distro ? ['--distribution', settings.distro] : []), ...(settings.user ? ['--user', settings.user] : []),
    '--cd', '~', '--exec', '/bin/sh', '-c', bootstrap];
}
export function childEnvironment(environment = process.env) {
  const env = { ...environment };
  // 隔离宿主 DSH 配置，并移除会改变 Linux Node 启动方式的 Electron 标记。
  delete env.DSH_HOME; delete env.ELECTRON_RUN_AS_NODE;
  if (env.WSLENV) env.WSLENV = env.WSLENV.split(':').filter(item => !/^DSH_HOME(?:\/|$)/.test(item)).join(':');
  return env;
}
export async function waitForHost(origin, identity, signal, { timeoutMs = 15000, request = fetch } = {}) {
  const { key, route } = identity || {};
  if (!/^[a-f0-9]{64}$/.test(key || '') || !/^\/_dsh_host_[a-f0-9]{32}$/.test(route || '')) throw new Error('WSL DSH 身份验证配置无效。');
  const until = Date.now() + timeoutMs;
  do {
    signal.throwIfAborted();
    const nonce = randomBytes(32).toString('hex');
    const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(1000)]);
    const wait = promise => new Promise((resolve, reject) => {
      const abort = () => { requestSignal.removeEventListener('abort', abort); reject(requestSignal.reason); };
      requestSignal.addEventListener('abort', abort, { once: true });
      Promise.resolve(promise).then(value => { requestSignal.removeEventListener('abort', abort); resolve(value); }, error => {
        requestSignal.removeEventListener('abort', abort); reject(error);
      });
      if (requestSignal.aborted) abort();
    });
    let reader;
    try {
      const response = await wait(request(new URL(`${route}?nonce=${nonce}`, origin), {
        method: 'GET', redirect: 'manual', cache: 'no-store',
        signal: requestSignal,
      }));
      if (response.status === 200 && response.headers.get('cache-control')?.toLowerCase().includes('no-store')) {
        reader = response.body?.getReader();
        const chunks = [];
        let size = 0;
        if (reader) {
          while (true) {
            const { done, value } = await wait(reader.read());
            if (done) break;
            size += value.byteLength;
            if (size > 64) {
              void reader.cancel().catch(() => {});
              throw new Error('identity response too large');
            }
            chunks.push(Buffer.from(value));
          }
        }
        const body = Buffer.concat(chunks).toString('utf8');
        const expected = createHmac('sha256', Buffer.from(key, 'hex')).update(Buffer.from(nonce, 'hex')).digest('hex');
        if (/^[a-f0-9]{64}$/.test(body) && timingSafeEqual(Buffer.from(body), Buffer.from(expected))) return;
      } else if (response.body) void response.body.cancel().catch(() => {});
    } catch { if (reader) void reader.cancel().catch(() => {}); signal.throwIfAborted(); }
    await new Promise(resolve => { const timer = setTimeout(done, 150); function done() { clearTimeout(timer); signal.removeEventListener('abort', done); resolve(); } signal.addEventListener('abort', done, { once: true }); });
  } while (Date.now() < until);
  throw new Error('WSL DSH 已启动，但 localhost 身份路由未通过验证。请检查端口转发和端口占用，并确认 WSL DSH 版本支持 --patch 临时身份路由。');
}

export class HostLauncher {
  constructor(config = {}, dependencies = {}) {
    this.platform = dependencies.platform ?? process.platform;
    this.spawn = dependencies.spawn ?? spawn;
    this.execFile = dependencies.execFile ?? execFile;
    this.probe = dependencies.probe ?? waitForHost;
    this.interopDirectories = dependencies.interopDirectories ?? windowsInteropDirectories;
    this.source = dependencies.source ?? fs.readFile(new URL('./wsl-supervisor.cjs', import.meta.url), 'utf8');
    this.startupMs = dependencies.startupMs ?? 120000;
    this.settingsFile = config.settingsFile ?? path.join(config.profileDir || process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'dsh-desktop-host-switcher', 'settings.json');
    this.settings = settingsOf(config);
    this.phase = 'idle'; this.error = null; this.current = null; this.starting = null; this.stopping = null; this.closed = false;
    this.initialized = this.load();
  }
  async load() {
    try { this.settings = settingsOf(JSON.parse(await fs.readFile(this.settingsFile, 'utf8'))); }
    catch (error) { if (error.code !== 'ENOENT') this.error = '插件启动偏好无法读取，请重新保存设置。'; }
  }
  snapshot() {
    return { supported: this.platform === 'win32', phase: this.phase, settings: { ...this.settings }, error: this.error,
      activeSettings: this.current?.settings ? { ...this.current.settings } : null,
      instanceId: this.phase === 'running' ? this.current.id : null };
  }
  async configure(value) {
    await this.initialized;
    if (this.closed || this.saving) throw new Error('插件已停止或正在保存设置，请稍后重试。');
    const settings = settingsOf(value);
    this.saving = true;
    const temp = this.settingsFile + '.' + randomUUID() + '.tmp';
    try {
      await fs.mkdir(path.dirname(this.settingsFile), { recursive: true });
      await fs.writeFile(temp, JSON.stringify(settings, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
      await fs.rename(temp, this.settingsFile);
      this.settings = settings;
      if (!this.current) this.error = null;
      return this.snapshot();
    } finally { this.saving = false; await fs.unlink(temp).catch(() => {}); }
  }
  async distros() {
    if (this.platform !== 'win32') return [];
    return new Promise((resolve, reject) => this.execFile(wslExecutable(), ['--list', '--quiet'],
      { encoding: 'buffer', timeout: 10000, maxBuffer: 65536, windowsHide: true }, (error, stdout) => {
        if (error) { reject(new Error('无法列出 WSL 发行版，请检查 WSL 是否已安装。')); return; }
        const output = stdout.toString(stdout.includes(0) ? 'utf16le' : 'utf8').replace(/^\uFEFF/, '');
        resolve(output.split(/\r?\n/).map(line => line.trim()).filter(line => line && !/^docker-desktop(?:-data)?$/i.test(line)));
      }));
  }
  async installation(value) {
    if (this.closed || this.platform !== 'win32') throw new Error('此检查仅适用于 Windows DSH Desktop 的 WSL 环境。');
    const settings = settingsOf(value);
    return new Promise((resolve, reject) => this.execFile(wslExecutable(), wslArguments(settings, versionProbe),
      { encoding: 'utf8', timeout: 30000, maxBuffer: 65536, windowsHide: true, env: childEnvironment(), cwd: process.env.SystemRoot || undefined },
      (error, stdout) => {
        if (error) { reject(new Error('无法检查 DSH 版本，请检查 WSL 发行版、用户、Node.js 环境和可执行文件。')); return; }
        try {
          const result = JSON.parse(stdout);
          if (result.installed) result.version = redact(result.version).slice(0, 200);
          resolve(result);
        } catch { reject(new Error('DSH 版本检查响应无效。')); }
      }));
  }
  start() {
    if (this.closed) return Promise.reject(new Error('插件已停止。'));
    if (this.platform !== 'win32') return Promise.reject(new Error('此插件仅在 Windows DSH Desktop 启动 WSL Host。'));
    if (this.phase === 'stopping' || this.stopping || this.saving) return Promise.reject(new Error('正在停止或保存设置，请稍后重试。'));
    if (this.starting) return this.starting;
    if (this.phase === 'running') return Promise.resolve(this.snapshot());
    const run = { id: randomUUID(), controller: new AbortController(), child: null, url: null, exited: false };
    this.current = run; this.phase = 'starting'; this.error = null;
    const operation = this.launch(run).catch(async error => {
      await this.terminate(run);
      if (this.current === run && this.phase !== 'stopping') { this.phase = 'error'; this.error = redact(error.message); this.current = null; }
      throw new Error(redact(error.message));
    }).finally(() => { if (this.starting === operation) this.starting = null; });
    this.starting = operation;
    operation.catch(() => {});
    return operation;
  }
  async launch(run) {
    await this.initialized;
    run.settings = { ...this.settings };
    const source = await this.source;
    const windowsDirectories = await this.interopDirectories();
    run.controller.signal.throwIfAborted();
    const child = run.child = this.spawn(wslExecutable(), wslArguments(run.settings, source, windowsDirectories), {
      stdio: ['pipe', 'pipe', 'pipe'], shell: false, windowsHide: true, env: childEnvironment(),
      cwd: process.env.SystemRoot || undefined,
    });
    run.closed = new Promise(resolve => child.once('close', (code) => {
      run.exited = true; run.url = null; resolve();
      if (this.current === run && this.phase === 'running') {
        this.current = null; this.phase = 'error'; this.error = `WSL DSH 已退出（${code ?? '连接关闭'}）。可重新启动。`;
      } else if (this.current === run && this.phase === 'stopping') {
        this.current = null; this.phase = 'idle'; this.error = null;
      }
    }));
    const ready = await this.readReady(run);
    await this.probe(new URL(ready.url).origin, ready.identity, run.controller.signal);
    if (this.current !== run || run.exited || run.controller.signal.aborted) throw cancelled();
    run.url = ready.url; this.phase = 'running';
    return this.snapshot();
  }
  readReady(run) {
    const child = run.child, signal = run.controller.signal;
    return new Promise((resolve, reject) => {
      const decoder = new StringDecoder('utf8');
      let pending = '', stderr = '', stderrPending = '', discardingStderr = false, settled = false;
      const finish = (error, ready) => {
        if (settled) return; settled = true; clearTimeout(timer);
        signal.removeEventListener('abort', abort);
        error ? reject(error) : resolve(ready);
      };
      const abort = () => finish(cancelled());
      const timer = setTimeout(() => finish(new Error('WSL DSH 启动超时。请在该 Linux 用户的登录环境检查 node 和 dsh。')), this.startupMs);
      child.stderr.on('data', chunk => {
        stderrPending += chunk.toString('utf8');
        let end;
        while ((end = stderrPending.indexOf('\n')) >= 0) {
          const line = stderrPending.slice(0, end); stderrPending = stderrPending.slice(end + 1);
          if (!discardingStderr && line.length <= 16384) stderr = (stderr + redact(line) + '\n').slice(-8192);
          discardingStderr = false;
        }
        if (stderrPending.length > 16384) { stderrPending = ''; discardingStderr = true; }
      });
      child.stdin.on('error', () => {});
      child.once('error', error => finish(new Error(`无法启动 WSL：${error.code || 'unknown'}。`)));
      child.once('close', () => {
        if (!discardingStderr) stderr += redact(stderrPending);
        finish(new Error('WSL DSH 在就绪前退出。' + (stderr ? '\n' + stderr : '')));
      });
      child.stdout.on('data', chunk => {
        pending += decoder.write(chunk);
        let end;
        while ((end = pending.indexOf('\n')) >= 0) {
          const line = pending.slice(0, end); pending = pending.slice(end + 1);
          if (line.length > 16384) { finish(new Error('WSL 启动响应超过上限。')); continue; }
          try {
            const event = JSON.parse(line);
            if (event.type === 'ready' && !settled) {
              if (!/^[a-f0-9]{64}$/.test(event.identityKey || '') || !/^\/_dsh_host_[a-f0-9]{32}$/.test(event.identityRoute || '')) {
                finish(new Error('WSL 身份验证启动响应无效。'));
              } else finish(null, { url: launchUrl(event.url), identity: { key: event.identityKey, route: event.identityRoute } });
            }
            if (event.type === 'error') finish(new Error(redact(event.message)));
            if (event.type === 'exit' && !settled) finish(new Error(`Linux DSH 启动失败（${event.code ?? '中断'}）。\n${redact(event.message || '')}`));
          } catch { finish(new Error('WSL 启动响应无效。')); }
        }
        if (pending.length > 16384) { pending = ''; finish(new Error('WSL 启动响应超过上限。')); }
      });
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) abort();
    });
  }
  open() {
    if (this.phase !== 'running' || !this.current?.url) throw new Error('WSL Host 尚未运行。');
    return { instanceId: this.current.id, url: this.current.url };
  }
  terminate(run) {
    if (run.ending) return run.ending;
    run.ending = (async () => {
      run.controller.abort(cancelled()); run.url = null;
      if (!run.child || run.exited) return;
      run.child.stdin.end('{"type":"stop"}\n');
      for (const force of [false, true]) {
        if (force) run.child.kill();
        let timer;
        await Promise.race([run.closed, new Promise(resolve => { timer = setTimeout(resolve, 5000); })]);
        clearTimeout(timer);
        if (run.exited) return;
      }
      const message = '尚未确认 WSL 启动进程退出，请重试停止后再启动。';
      if (this.current === run) { this.phase = 'stopping'; this.error = message; }
      throw new Error(message);
    })().catch(error => { run.ending = null; throw error; });
    return run.ending;
  }
  stop() {
    if (this.stopping) return this.stopping;
    const run = this.current;
    if (!run) { this.phase = 'idle'; this.error = null; return Promise.resolve(this.snapshot()); }
    this.phase = 'stopping';
    const operation = (async () => {
      await this.terminate(run);
      await this.starting?.catch(() => {});
      if (this.current === run) this.current = null;
      this.phase = 'idle'; this.error = null;
      return this.snapshot();
    })().finally(() => { this.stopping = null; });
    this.stopping = operation;
    return operation;
  }
  async close() { this.closed = true; await this.stop(); }
}
