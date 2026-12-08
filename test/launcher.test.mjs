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
import { HostLauncher, childEnvironment, wslArguments, waitForHost, windowsInteropDirectories } from '../src/launcher.mjs';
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
  for (const url of ['https://evil.test/?token=x', 'http://127.0.0.1:3456/other?token=x', 'http://127.0.0.1:3456/', 'http://127.0.0.1:3456/?token=x&host=evil', 'http://127.0.0.1:3456/?token=x&token=y']) assert.throws(() => launchUrl(url));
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

test('Windows discovery forwards only verified interop helpers and one VS Code CLI directory', async () => {
  const files = new Set(['D:\\Windows\\explorer.exe', 'D:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', 'D:\\Apps\\Code\\bin\\code']);
  const environment = { SystemRoot: 'D:\\Windows', Path: 'D:\\Node;"D:\\Apps\\Code\\bin";D:\\Apps\\Code\\bin', LOCALAPPDATA: 'D:\\Users\\dev\\AppData\\Local', DSH_HOME: 'private' };
  assert.deepEqual(await windowsInteropDirectories(environment, async file => files.has(file)), [
    'D:\\Windows', 'D:\\Windows\\System32\\WindowsPowerShell\\v1.0', 'D:\\Apps\\Code\\bin',
  ]);
  assert.deepEqual(await windowsInteropDirectories({ LOCALAPPDATA: 'C:\\Users\\dev\\AppData\\Local' },
    async file => file === 'C:\\Users\\dev\\AppData\\Local\\Programs\\Microsoft VS Code\\bin\\code'),
  ['C:\\Users\\dev\\AppData\\Local\\Programs\\Microsoft VS Code\\bin']);
  assert.deepEqual(await windowsInteropDirectories({}, async () => false), []);
});

test('installation checks use draft distro/user and the login shell, report versions or missing commands without launching a Host', async t => {
  if (!await fs.access('/bin/zsh').then(() => true, () => false)) { t.skip('requires Linux zsh'); return; }
  let directory, captured;
  const result = await launcher(t, undefined, { execFile: (file, args, options, callback) => {
    captured = { file, args, options };
    const command = args.slice(args.indexOf('--exec') + 1);
    return execFile(command[0], command.slice(1), { ...options,
      cwd: directory, env: { ...options.env, PATH: `${directory}/bin:/usr/bin:/bin`, ZDOTDIR: directory } }, callback);
  } });
  directory = result.directory;
  const bin = path.join(directory, 'bin');
  await fs.mkdir(bin);
  await fs.writeFile(path.join(bin, 'getent'), '#!/bin/sh\nprintf "fixture:x:1000:1000::/unused:/bin/zsh\\n"\n', { mode: 0o755 });
  const nodeDirectory = "'" + path.dirname(process.execPath).replaceAll("'", "'\\''") + "'";
  await fs.writeFile(path.join(directory, '.zshrc'), `export PATH='${bin}':${nodeDirectory}:$PATH\nprintf "profile noise\\n"\n`);
  const executable = path.join(bin, 'dsh');
  await fs.writeFile(executable, '#!/bin/sh\n[ "$#" -eq 1 ] && [ "$1" = --version ] || exit 9\nprintf "9.8.7-fixture\\n"\n', { mode: 0o755 });
  const settings = { distro: 'Other distro', user: 'other-user', command: 'dsh' };
  assert.deepEqual(await result.host.installation(settings), { installed: true, version: '9.8.7-fixture' });
  assert.deepEqual(captured.args.slice(0, 4), ['--distribution', 'Other distro', '--user', 'other-user']);
  assert.equal(captured.options.windowsHide, true); assert.equal(captured.options.env.DSH_HOME, undefined);
  assert.equal(result.host.snapshot().phase, 'idle'); assert.equal(result.processes.length, 0);
  assert.notEqual(result.host.snapshot().settings.distro, settings.distro);
  const unusual = path.join(directory, "dsh'$(touch injected)");
  await fs.copyFile(executable, unusual);
  assert.deepEqual(await result.host.installation({ ...settings, command: unusual }), { installed: true, version: '9.8.7-fixture' });
  assert.equal(await fs.stat(path.join(directory, 'injected')).catch(() => null), null);
  assert.deepEqual(await result.host.installation({ ...settings, command: 'dsh-not-installed-fixture' }), { installed: false, version: null });
  await fs.writeFile(executable, '#!/bin/sh\nexit 2\n', { mode: 0o755 });
  await assert.rejects(result.host.installation(settings), /无法检查 DSH 版本/);
  await assert.rejects(result.host.installation({ command: 'dsh --version' }), /不要附加参数/);
});

test('interop paths are appended after shell initialization without replacing Linux Node or executing path data', async t => {
  if (!await fs.access('/bin/zsh').then(() => true, () => false)) { t.skip('requires Linux zsh'); return; }
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-switcher-interop-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const bin = path.join(directory, 'bin'), helpers = path.join(directory, 'helpers');
  await fs.mkdir(bin); await fs.mkdir(helpers);
  await fs.writeFile(path.join(bin, 'getent'), '#!/bin/sh\nprintf "fixture:x:1000:1000::/unused:/bin/zsh\\n"\n', { mode: 0o755 });
  await fs.writeFile(path.join(bin, 'wslpath'), '#!/bin/sh\nprintf "%s" "$2" > "$DSH_TEST_DIRECTORY/received-path"\nprintf "%s\\n" "$DSH_TEST_DIRECTORY/helpers"\n', { mode: 0o755 });
  await fs.writeFile(path.join(helpers, 'node'), '#!/bin/sh\nexit 99\n', { mode: 0o755 });
  await fs.writeFile(path.join(helpers, 'powershell.exe'), '#!/bin/sh\nprintf "windows-helper"\n', { mode: 0o755 });
  const nodeDirectory = "'" + path.dirname(process.execPath).replaceAll("'", "'\\''") + "'";
  await fs.writeFile(path.join(directory, '.zshrc'), `export PATH=${nodeDirectory}:$PATH\n`);
  const windowsDirectory = `D:\\apps' $(touch ${directory}/injected)`;
  const args = wslArguments(settingsOf(), 'const {execFileSync}=require("node:child_process");process.stdout.write(JSON.stringify({node:process.execPath,path:process.env.PATH,helper:execFileSync("powershell.exe",{encoding:"utf8"})}))', [windowsDirectory]);
  const command = args.slice(args.indexOf('--exec') + 1);
  const { stdout } = await promisify(execFile)(command[0], command.slice(1), { timeout: 10000,
    env: { ...childEnvironment(), PATH: `${bin}:/usr/bin:/bin`, ZDOTDIR: directory, DSH_TEST_DIRECTORY: directory } });
  const result = JSON.parse(stdout);
  assert.equal(result.node, process.execPath); assert.equal(result.helper, 'windows-helper');
  assert.ok(result.path.endsWith(':' + helpers));
  assert.equal(await fs.readFile(path.join(directory, 'received-path'), 'utf8'), windowsDirectory);
  assert.equal(await fs.stat(path.join(directory, 'injected')).catch(() => null), null);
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
  await host.stop(); assert.equal(host.snapshot().phase, 'idle'); assert.throws(() => host.open());
});

test('supervisor ignores duplicate-token readiness URLs and accepts the following valid URL', async t => {
  const { host } = await launcher(t, 'duplicate-token');
  await host.start();
  const url = new URL(host.open().url);
  assert.deepEqual(url.searchParams.getAll('token'), ['test-secret']);
  await host.stop();
});

test('saving during startup or running preserves the current target and uses new preferences on the next start', async t => {
  let releaseSource;
  const pendingSource = new Promise(resolve => { releaseSource = resolve; });
  const { host, processes } = await launcher(t, undefined, { source: pendingSource });
  const spawnHost = host.spawn, launches = [];
  host.spawn = (file, args, options) => { launches.push(args); return spawnHost(file, args, options); };
  await host.initialized;
  const original = { ...host.snapshot().settings };
  const starting = host.start();
  await host.configure({ distro: 'Debian', user: 'dev', command: '/usr/bin/dsh' });
  assert.equal(host.snapshot().phase, 'starting');
  assert.deepEqual(host.snapshot().activeSettings, original);
  releaseSource(source); await starting;
  assert.notEqual(launches[0][0], '--distribution');
  assert.ok(launches[0].at(-1).includes(Buffer.from(JSON.stringify({ command: original.command })).toString('base64')));
  const instance = host.snapshot().instanceId, entry = host.open();
  const configured = await host.configure({ distro: 'Other', user: 'other', command: 'dsh', defaultHost: true });
  assert.equal(configured.instanceId, instance);
  assert.deepEqual(configured.activeSettings, original);
  assert.equal(configured.settings.distro, 'Other');
  assert.equal(processes.length, 1); assert.deepEqual(host.open(), entry);
  assert.equal(JSON.parse(await fs.readFile(host.settingsFile, 'utf8')).distro, 'Other');
  await host.stop();
  assert.equal(host.snapshot().activeSettings, null);
  const restarted = await host.start();
  assert.equal(restarted.activeSettings.distro, 'Other');
  assert.equal(restarted.activeSettings.user, 'other');
  assert.equal(restarted.activeSettings.command, 'dsh');
  assert.deepEqual(launches[1].slice(0, 4), ['--distribution', 'Other', '--user', 'other']);
  assert.notEqual(restarted.instanceId, instance); assert.equal(processes.length, 2);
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
  const grandchild = await until(async () => Number(await fs.readFile(path.join(directory, 'grandchild.pid'), 'utf8').catch(() => '0')));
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
  assert.deepEqual(restored.snapshot().settings, { defaultHost: false, distro: 'Ubuntu', user: 'dev', command: '/usr/bin/dsh' });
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
  const configured = await host.configure({ distro: 'Other' });
  assert.equal(configured.phase, 'stopping'); assert.match(configured.error, /尚未确认/);
  assert.notEqual(configured.activeSettings.distro, 'Other');
  const retry = host.stop();
  child.emit('close', null);
  await retry;
  assert.equal(host.snapshot().phase, 'idle'); assert.equal(host.current, null);
});
