import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { HostLauncher, childEnvironment, wslArguments, waitForHost } from '../src/launcher.mjs';
import { launchUrl, settingsOf, redact } from '../src/urls.mjs';

const source = await fs.readFile(new URL('../src/wsl-supervisor.cjs', import.meta.url), 'utf8');
const fixture = fileURLToPath(new URL('./fixtures/dsh.cjs', import.meta.url));
await fs.chmod(fixture, 0o755);
async function launcher(t, mode, extra = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-switcher-test-'));
  const processes = [];
  const host = new HostLauncher({ settingsFile: path.join(directory, 'settings.json'), command: fixture }, {
    platform: 'win32', source,
    spawn: () => {
      const child = spawn(process.execPath, ['-e', source, Buffer.from(JSON.stringify({ command: fixture })).toString('base64')], {
        env: { ...process.env, DSH_FIXTURE_DIR: directory, DSH_FIXTURE_MODE: mode }, stdio: ['pipe', 'pipe', 'pipe'],
      });
      processes.push(child); return child;
    }, ...extra,
  });
  t.after(async () => { await host.close(); await fs.rm(directory, { recursive: true, force: true }); });
  return { host, directory, processes };
}
const until = async callback => { for (let i = 0; i < 150; i++) { const result = await callback(); if (result) return result; await new Promise(resolve => setTimeout(resolve, 20)); } throw new Error('condition timed out'); };
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };

test('launch settings accept one executable, not a shell command; URLs remain exact loopback login entries', () => {
  assert.equal(settingsOf({ command: '/home/a path/dsh' }).command, '/home/a path/dsh');
  for (const command of ['dsh web', '--help', 'x\ny', 'bin/dsh']) assert.throws(() => settingsOf({ command }));
  assert.equal(launchUrl('http://127.0.0.1:3456/?token=a'), 'http://127.0.0.1:3456/?token=a');
  for (const url of ['https://evil.test/?token=x', 'http://127.0.0.1:3456/other?token=x', 'http://127.0.0.1:3456/', 'http://127.0.0.1:3456/?token=x&host=evil']) assert.throws(() => launchUrl(url));
  assert.doesNotMatch(redact('http://127.0.0.1:1/?token=secret&auth=another'), /secret|another/);
});

test('WSL command fixes the web arguments and keeps user values out of shell interpolation', () => {
  const settings = settingsOf({ distro: 'Ubuntu 24', user: 'dev', command: "/home/a'b/$(touch bad)/dsh" });
  const args = wslArguments(settings, source);
  assert.deepEqual(args.slice(0, 4), ['--distribution', 'Ubuntu 24', '--user', 'dev']);
  assert.doesNotMatch(args.at(-1), /touch bad/);
  const env = childEnvironment({ DSH_HOME: 'C:\\private', ELECTRON_RUN_AS_NODE: '1', WSLENV: 'DSH_HOME/p:TEST/u', TEST: 'ok' });
  assert.equal(env.DSH_HOME, undefined); assert.equal(env.ELECTRON_RUN_AS_NODE, undefined); assert.equal(env.WSLENV, 'TEST/u');
});

test('WSL bootstrap uses the selected user shell and loads its interactive login profile', async t => {
  if (!await fs.access('/bin/zsh').then(() => true, () => false)) { t.skip('requires Linux zsh'); return; }
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-switcher-profile-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  await fs.mkdir(path.join(directory, 'bin'));
  await fs.writeFile(path.join(directory, 'bin/getent'), '#!/bin/sh\nprintf "fixture:x:1000:1000::/unused:/bin/zsh\\n"\n', { mode: 0o755 });
  await fs.writeFile(path.join(directory, '.zprofile'), 'export DSH_TEST_LOGIN=loaded\nprintf "login profile output\\n"\n');
  const nodeDirectory = "'" + path.dirname(process.execPath).replaceAll("'", "'\\''") + "'";
  await fs.writeFile(path.join(directory, '.zshrc'), `[[ -o interactive ]] || return\nexport PATH=${nodeDirectory}:$PATH\nexport DSH_TEST_INTERACTIVE=loaded\nprintf "interactive profile output\\n"\n`);
  const args = wslArguments(settingsOf(), 'process.stdout.write(JSON.stringify({ login: process.env.DSH_TEST_LOGIN, interactive: process.env.DSH_TEST_INTERACTIVE, command: JSON.parse(Buffer.from(process.argv[1], "base64")).command }))');
  const command = args.slice(args.indexOf('--exec') + 1);
  const { stdout, stderr } = await promisify(execFile)(command[0], command.slice(1), {
    timeout: 10000, env: { ...childEnvironment(), PATH: `${directory}/bin:/usr/bin:/bin`, ZDOTDIR: directory },
  });
  assert.deepEqual(JSON.parse(stdout), { login: 'loaded', interactive: 'loaded', command: 'dsh' });
  assert.match(stderr, /login profile output/); assert.match(stderr, /interactive profile output/);
});

test('concurrent starts share one owned process; random-port login works and status stays credential-free', async t => {
  const { host, processes, directory } = await launcher(t);
  const first = host.start(), second = host.start();
  assert.equal(first, second);
  const state = await first;
  assert.equal(state.phase, 'running'); assert.equal(processes.length, 1);
  assert.doesNotMatch(JSON.stringify(state), /test-secret|token=|http:/);
  const response = await fetch(host.open().url, { redirect: 'manual' });
  assert.equal(response.status, 303); assert.ok(response.headers.get('set-cookie'));
  const started = JSON.parse(await fs.readFile(path.join(directory, 'started.json'), 'utf8'));
  assert.deepEqual(started.args, ['web', '--no-open', '--host', '127.0.0.1', '--port', '0']);
  await assert.rejects(host.configure({ distro: 'Other' }), /停止/);
  await host.stop(); assert.equal(host.snapshot().phase, 'idle'); assert.throws(() => host.open());
});

test('startup failure redacts child diagnostics and can be cleared without touching another host', async t => {
  const { host } = await launcher(t, 'fail');
  await assert.rejects(host.start(), /启动失败/);
  assert.equal(host.snapshot().phase, 'error');
  assert.doesNotMatch(host.snapshot().error, /DO-NOT-EXPOSE/);
  await host.stop(); assert.equal(host.snapshot().phase, 'idle');
});

test('stop during startup cancels readiness and kills the Linux child process group', async t => {
  const { host, directory } = await launcher(t, 'slow');
  const starting = host.start();
  const started = await until(async () => JSON.parse(await fs.readFile(path.join(directory, 'started.json'), 'utf8').catch(() => 'null')));
  const grandchild = Number(await fs.readFile(path.join(directory, 'grandchild.pid'), 'utf8'));
  await host.stop(); await assert.rejects(starting, /取消/);
  await until(() => !alive(started.pid) && !alive(grandchild));
  assert.equal(host.snapshot().phase, 'idle');
});

test('closing the parent pipe cleans the child and its descendants even without a stop RPC', async t => {
  const { host, directory, processes } = await launcher(t);
  await host.start();
  const started = JSON.parse(await fs.readFile(path.join(directory, 'started.json'), 'utf8'));
  const grandchild = Number(await fs.readFile(path.join(directory, 'grandchild.pid'), 'utf8'));
  processes[0].stdin.end();
  await until(() => !alive(started.pid) && !alive(grandchild));
  await until(() => host.snapshot().phase === 'error');
  assert.throws(() => host.open());
});

test('an unexpectedly killed DSH also loses its descendants and its cached credentials', async t => {
  const { host, directory } = await launcher(t);
  await host.start();
  const started = JSON.parse(await fs.readFile(path.join(directory, 'started.json'), 'utf8'));
  const grandchild = Number(await fs.readFile(path.join(directory, 'grandchild.pid'), 'utf8'));
  process.kill(started.pid, 'SIGKILL');
  await until(() => host.snapshot().phase === 'error');
  await until(() => !alive(grandchild));
  assert.throws(() => host.open());
});

test('unreachable localhost and readiness timeout both stop the owned Linux process', async t => {
  const { host, processes } = await launcher(t, undefined, { probe: async () => { throw new Error('localhost unavailable'); } });
  await assert.rejects(host.start(), /localhost unavailable/);
  assert.equal(processes[0].exitCode, 0);
  const slow = await launcher(t, 'slow', { startupMs: 100 });
  await assert.rejects(slow.host.start(), /启动超时/);
  assert.ok(slow.processes[0].exitCode !== null);
});

test('preferences persist independently; unsupported hosts do not attempt to start WSL', async t => {
  const { host } = await launcher(t);
  await host.configure({ distro: 'Ubuntu', user: 'dev', command: '/usr/bin/dsh' });
  const restored = new HostLauncher({ settingsFile: host.settingsFile });
  t.after(() => restored.close()); await restored.initialized;
  assert.deepEqual(restored.snapshot().settings, { distro: 'Ubuntu', user: 'dev', command: '/usr/bin/dsh' });
  if (process.platform !== 'win32') await assert.rejects(restored.start(), /Windows/);
});

test('reachability uses the clean origin, accepts authentication fences and responds to cancellation', async () => {
  let called;
  await waitForHost('http://127.0.0.1:3456', new AbortController().signal, { request: async (...args) => { called = args; return new Response(null, { status: 401 }); } });
  assert.equal(called[0], 'http://127.0.0.1:3456');
  const controller = new AbortController(); controller.abort();
  await assert.rejects(waitForHost('http://127.0.0.1:3456', controller.signal));
});

test('forced stop waits for process close and blocks restart while exit is unconfirmed', async t => {
  const child = new EventEmitter();
  child.stdin = new PassThrough(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
  let kills = 0;
  child.kill = () => { kills++; return true; };
  const { host } = await launcher(t, undefined, { spawn: () => {
    queueMicrotask(() => child.stdout.write('{"type":"ready","url":"http://127.0.0.1:3456/?token=private"}\n'));
    return child;
  }, probe: async () => {} });
  await host.start();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const stopping = host.stop();
  const rejected = assert.rejects(stopping, /尚未确认/);
  t.mock.timers.tick(5000); await new Promise(resolve => setImmediate(resolve));
  assert.equal(kills, 1); assert.equal(host.snapshot().phase, 'stopping');
  assert.ok(host.current); assert.throws(() => host.open());
  t.mock.timers.tick(5000); await rejected;
  assert.equal(host.snapshot().phase, 'stopping'); assert.ok(host.current);
  await assert.rejects(host.start(), /正在停止/);
  await assert.rejects(host.configure({ distro: 'Other' }), /停止/);
  const retry = host.stop();
  child.emit('close', null);
  await retry;
  assert.equal(host.snapshot().phase, 'idle'); assert.equal(host.current, null);
});
