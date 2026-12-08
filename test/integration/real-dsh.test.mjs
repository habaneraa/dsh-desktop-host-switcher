import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { HostLauncher } from '../../src/launcher.mjs';

test('real DSH loads the generated identity overlay and shuts down with its supervisor', async t => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-switcher-real-'));
  const source = await fs.readFile(new URL('../../src/wsl-supervisor.cjs', import.meta.url), 'utf8');
  const command = process.env.DSH_TEST_CLI || 'dsh';
  const env = { ...process.env, DSH_HOME: home };
  delete env.DSH_PROFILE_DIR;
  let child;
  const host = new HostLauncher({ settingsFile: path.join(home, 'switcher.json'), command }, {
    platform: 'win32', source, startupMs: 30000, interopDirectories: async () => [],
    // Bypass Windows/WSL transport while exercising the real Linux supervisor and CLI.
    spawn: () => child = spawn(process.execPath, ['-e', source, Buffer.from(JSON.stringify({ command })).toString('base64')], {
      env, stdio: ['pipe', 'pipe', 'pipe'],
    }),
  });
  t.after(async () => {
    await host.close();
    const resolved = await fs.realpath(home);
    assert.equal(path.dirname(resolved), await fs.realpath(os.tmpdir()));
    assert.ok(path.basename(resolved).startsWith('dsh-switcher-real-'));
    await fs.rm(resolved, { recursive: true, force: true });
  });
  const state = await host.start();
  assert.equal(state.phase, 'running');
  assert.equal(new URL(host.open().url).hostname, '127.0.0.1');
  assert.doesNotMatch(JSON.stringify(state), /identityKey|identityRoute|token=/);
  await host.stop();
  assert.equal(host.snapshot().phase, 'idle');
  assert.equal(child.exitCode, 0);
});
