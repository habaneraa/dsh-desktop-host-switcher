import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { dictionaries, translate } from '../src/locale.mjs';

test('English and Chinese UI dictionaries cover the same keys', () => {
  assert.deepEqual(Object.keys(dictionaries.en).sort(), Object.keys(dictionaries.zh).sort());
  assert.equal(translate('en')('local'), 'Local');
  assert.equal(translate('zh')('local'), '本机');
  for (const dictionary of Object.values(dictionaries)) assert.ok(Object.values(dictionary).every(value => typeof value === 'string' && value.trim()));
});

test('plugin styles use theme aliases and scope Windows titlebar coordination to the mounted plugin', async () => {
  const css = await fs.readFile(new URL('../src/client.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /#[\da-f]{3,8}\b|rgba?\(/i);
  const scope = 'html[data-windows-titlebar]:root:has(.dsh-host-switcher)';
  assert.ok(css.includes(scope));
  assert.doesNotMatch(css.replaceAll(scope, '.dsh-host-switcher'), /data-shell-overlay|data-rightbar|:global|(?:^|[},])\s*(?:body|html)\b/);
  assert.match(css, /--dsw-alias-label-primary/);
});
