import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const archive = path.resolve(process.argv[2] || 'dist/dsh-desktop-host-switcher-0.1.0.tgz');
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-switcher-package-'));
try {
  const result = spawnSync('tar', ['-xzf', archive, '-C', root], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const packageRoot = path.join(root, 'package');
  const manifest = JSON.parse(await fs.readFile(path.join(packageRoot, 'package.json'), 'utf8'));
  assert.equal(manifest.name, 'dsh-desktop-host-switcher');
  const plugin = await import(pathToFileURL(path.join(packageRoot, manifest.main)));
  assert.equal(plugin.name, manifest.name); assert.deepEqual(plugin.inject, ['connection']);
  await fs.access(path.join(packageRoot, 'src/wsl-supervisor.cjs'));
  await fs.access(path.join(packageRoot, 'docs/spec.md'));
  assert.equal(await fs.stat(path.join(packageRoot, 'node_modules')).catch(() => null), null);
  assert.equal(await fs.stat(path.join(packageRoot, '.test-output')).catch(() => null), null);
  let client;
  vm.runInNewContext(await fs.readFile(path.join(packageRoot, 'lib/client.js'), 'utf8'), {
    window: { __ModuleLoader__: { load({ id, factory }) {
      assert.equal(id, manifest.name);
      client = factory(name => { assert.equal(name, 'react'); return createRequire(import.meta.url)('react'); });
    } } },
  });
  assert.equal(client.name, 'dsh-desktop-host-switcher-client'); assert.equal(typeof client.apply, 'function');
  console.log('Package contents, host ESM entry and DSH client module loader passed.');
} finally { await fs.rm(root, { recursive: true, force: true }); }
