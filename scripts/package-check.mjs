import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';

const local = JSON.parse(await fs.readFile('package.json', 'utf8'));
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-switcher-package-'));
try {
  let archive;
  if (process.argv[2]) archive = path.resolve(process.argv[2]);
  else {
    // Exercise prepack and inspect this checkout, never a stale archive in dist.
    const prepared = spawnSync(process.execPath, [process.env.npm_execpath, 'run', 'prepack'], { stdio: 'inherit' });
    assert.equal(prepared.status, 0, 'Package preparation failed.');
    const packed = spawnSync(process.execPath, [process.env.npm_execpath, 'pack', '--ignore-scripts', '--json', '--pack-destination', root], { encoding: 'utf8' });
    assert.equal(packed.status, 0, packed.stderr || packed.stdout);
    archive = path.join(root, Object.values(JSON.parse(packed.stdout))[0].filename);
  }
  const result = spawnSync('tar', ['-xzf', archive, '-C', root], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const packageRoot = path.join(root, 'package');
  const manifest = JSON.parse(await fs.readFile(path.join(packageRoot, 'package.json'), 'utf8'));
  assert.equal(manifest.name, '@habaneraa/dsh-desktop-host-switcher');
  assert.equal(manifest.version, local.version);
  assert.equal(manifest.engines.dsh, local.engines.dsh);
  assert.equal(manifest.engines.dsh, '>=0.3.0-rc.1', 'Keep future DSH versions eligible without an upper bound');
  assert.equal(manifest.dsh.client.immediately, true);
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-layout'));
  assert.equal(manifest.exports['./locale/*.json'], './locale/*.json');
  for (const locale of ['en', 'zh']) {
    const resource = JSON.parse(await fs.readFile(path.join(packageRoot, 'locale', locale + '.json'), 'utf8'));
    assert.ok(resource.meta.title.trim()); assert.ok(resource.meta.description.trim());
  }
  const icon = await fs.readFile(path.join(packageRoot, manifest.exports['./icon']));
  assert.ok(icon.length < 262144);
  const svg = new JSDOM(icon.toString(), { contentType: 'image/svg+xml' });
  assert.equal(svg.window.document.documentElement.localName, 'svg'); svg.window.close();
  const plugin = await import(pathToFileURL(path.join(packageRoot, manifest.main)));
  assert.equal(plugin.name, manifest.name); assert.deepEqual(plugin.inject, ['connection']);
  await fs.access(path.join(packageRoot, 'src/wsl-supervisor.cjs'));
  const patch = await fs.readFile(path.join(packageRoot, manifest.dsh.bundle.patch), 'utf8');
  assert.ok(patch.includes(`name: '${manifest.name}'`));
  await fs.access(path.join(packageRoot, 'docs/spec.md'));
  await fs.access(path.join(packageRoot, 'LICENSE'));
  await fs.access(path.join(packageRoot, 'THIRD_PARTY_NOTICES.md'));
  for (const document of ['README.md', 'CONTRIBUTING.md', 'SECURITY.md', 'CHANGELOG.md']) {
    await fs.access(path.join(packageRoot, document));
  }
  assert.equal(await fs.stat(path.join(packageRoot, 'node_modules')).catch(() => null), null);
  assert.equal(await fs.stat(path.join(packageRoot, '.test-output')).catch(() => null), null);
  let client;
  vm.runInNewContext(await fs.readFile(path.join(packageRoot, 'lib/client.js'), 'utf8'), {
    window: { __ModuleLoader__: { load({ id, factory }) {
      assert.equal(id, manifest.name);
      client = factory(name => { assert.equal(name, 'react'); return createRequire(import.meta.url)('react'); });
    } } },
  });
  assert.equal(client.name, manifest.name + '-client'); assert.equal(typeof client.apply, 'function');
  console.log('Package contents, host ESM entry and DSH client module loader passed.');
} finally { await fs.rm(root, { recursive: true, force: true }); }
