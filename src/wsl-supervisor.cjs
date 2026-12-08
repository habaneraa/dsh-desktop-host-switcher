// 使用独立监督进程，才能统一回收 DSH 及其派生进程。
const { spawn } = require('node:child_process');
const { homedir } = require('node:os');
const { StringDecoder } = require('node:string_decoder');

const emit = value => process.stdout.write(JSON.stringify(value) + '\n');
if (process.platform !== 'linux') {
  emit({ type: 'error', message: 'WSL 中的 node 必须是 Linux Node.js。' });
  process.exit(1);
}
const config = JSON.parse(Buffer.from(process.argv[1], 'base64').toString('utf8'));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(config.command, ['web', '--no-open', '--host', '127.0.0.1', '--port', '0'], {
  cwd: homedir(), env, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
});
let stopping = false, ready = false, timer, input = '';
const diagnostics = [];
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
          ready = true; emit({ type: 'ready', url: url.href }); return;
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
