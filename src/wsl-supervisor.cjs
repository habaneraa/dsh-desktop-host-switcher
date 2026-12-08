// 使用独立监督进程，才能统一回收 DSH 及其派生进程。
const { spawn } = require('node:child_process');
const os = require('node:os');
const { StringDecoder } = require('node:string_decoder');
const fsSync = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const emit = value => process.stdout.write(JSON.stringify(value) + '\n');
if (process.platform !== 'linux') {
  emit({ type: 'error', message: 'WSL 中的 node 必须是 Linux Node.js。' });
  process.exit(1);
}
const config = JSON.parse(Buffer.from(process.argv[1], 'base64').toString('utf8'));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
let tempDir, child, identity;
let stopping = false, ready = false, timer, input = '';
const diagnostics = [];
function identityPlugin(key, route) {
  return `import { createHmac } from 'node:crypto';
export const name = 'dsh-wsl-host-identity';
export const inject = ['webServer'];
export function apply(ctx) {
  const key = Buffer.from(${JSON.stringify(key)}, 'hex');
  ctx.effect(() => ctx.webServer.register({ kind: 'exact', path: ${JSON.stringify(route)}, auth: 'anonymous', handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET') { res.writeHead(405); res.end(); return; }
    const values = new URL(req.url, 'http://127.0.0.1').searchParams.getAll('nonce');
    if (values.length !== 1 || !/^[a-f0-9]{64}$/.test(values[0])) { res.writeHead(400); res.end(); return; }
    const response = createHmac('sha256', key).update(Buffer.from(values[0], 'hex')).digest('hex');
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=us-ascii' }); res.end(response);
  } }));
}
`;
}
function cleanup() {
  if (!tempDir) return;
  const directory = tempDir; tempDir = null;
  fsSync.rmSync(directory, { recursive: true, force: true });
}
function prepareIdentity() {
  const key = crypto.randomBytes(32).toString('hex');
  const route = `/_dsh_host_${crypto.randomBytes(16).toString('hex')}`;
  tempDir = fsSync.mkdtempSync(path.join(os.tmpdir(), 'dsh-wsl-host-'));
  fsSync.chmodSync(tempDir, 0o700);
  const plugin = path.join(tempDir, 'identity.mjs');
  const overlay = path.join(tempDir, 'overlay.yml');
  fsSync.writeFileSync(plugin, identityPlugin(key, route), { mode: 0o600, flag: 'wx' });
  fsSync.writeFileSync(overlay, JSON.stringify([{ insert: [{ id: 'dsh-wsl-host-identity', name: plugin }] }]), { mode: 0o600, flag: 'wx' });
  return { key, route, overlay };
}
try {
  identity = prepareIdentity();
  child = spawn(config.command, ['--profile', 'web', '--patch', identity.overlay, '--no-open', '--host', '127.0.0.1', '--port', '0'], {
    cwd: os.homedir(), env, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
} catch (error) {
  if (tempDir) fsSync.rmSync(tempDir, { recursive: true, force: true });
  emit({ type: 'error', message: `DSH 启动失败：${error.code || 'temporary patch unavailable'}` });
  process.exit(1);
}
const clean = text => text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
  .replace(/([?&](?:token|auth|key)=)[^\s&#"']+/gi, '$1[redacted]');
function line(text, stdout) {
  if (stdout && !ready && !stopping) {
    const match = /(?:^|\s)dsh web:\s+(http:\/\/127\.0\.0\.1:\d+\/\?[^\s]+)/.exec(cleanAnsi(text));
    if (match) {
      try {
        const url = new URL(match[1]);
        if (url.port && url.searchParams.get('token') && url.pathname === '/' && !url.hash &&
            url.searchParams.getAll('token').length === 1 && [...url.searchParams.keys()].every(key => key === 'token')) {
          ready = true; emit({ type: 'ready', url: url.href, identityKey: identity.key, identityRoute: identity.route }); return;
        }
      } catch {}
    }
  }
  const safe = clean(text);
  if (safe.trim()) diagnostics.push(safe.slice(0, 1000));
  if (diagnostics.length > 8) diagnostics.shift();
}
function cleanAnsi(text) { return text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, ''); }
function read(stream, stdout) {
  const decoder = new StringDecoder('utf8');
  let pending = '', discarding = false;
  stream.on('data', chunk => {
    pending += decoder.write(chunk);
    let end;
    while ((end = pending.indexOf('\n')) >= 0) {
      const text = pending.slice(0, end); pending = pending.slice(end + 1);
      if (!discarding && text.length <= 16384) line(text, stdout);
      discarding = false;
    }
    if (pending.length > 16384) { pending = ''; discarding = true; }
  });
  stream.on('end', () => { pending += decoder.end(); if (!discarding && pending) line(pending, stdout); });
}
function kill(signal) { if (child.pid) { try { process.kill(-child.pid, signal); } catch {} } }
function stop() {
  if (stopping) return;
  // DSH 可能启动子进程；按进程组清理，避免停止后留下孤儿进程。
  stopping = true; kill('SIGTERM');
  timer = setTimeout(() => kill('SIGKILL'), 2000);
}
read(child.stdout, true); read(child.stderr, false);
child.once('error', error => emit({ type: 'error', message: error.code === 'ENOENT'
  ? 'Linux 登录环境找不到 DSH，请先安装 DSH 或填写其绝对路径。' : `DSH 启动失败：${error.code || 'unknown'}` }));
child.once('exit', () => {
  // DSH 崩溃后仍可能有子进程占用输出管道，因此也清理整个进程组。
  kill('SIGTERM');
  timer ??= setTimeout(() => kill('SIGKILL'), 2000);
});
child.once('close', async (code, signal) => {
  clearTimeout(timer);
  kill('SIGTERM');
  await new Promise(resolve => setTimeout(resolve, 150));
  kill('SIGKILL');
  await cleanup();
  emit({ type: 'exit', code, signal, message: diagnostics.join('\n') });
  process.stdin.destroy();
  process.exitCode = stopping || code === 0 ? 0 : 1;
});
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  input += chunk;
  if (input.length > 1024) { stop(); return; }
  if (input.includes('\n')) {
    try { if (JSON.parse(input.trim()).type === 'stop') stop(); } catch { stop(); }
    input = '';
  }
});
process.stdin.once('end', stop);
process.stdin.once('error', stop);
process.stdout.on('error', stop);
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, stop);
