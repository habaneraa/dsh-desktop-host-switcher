import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createClientModel } from '../src/client-model.mjs';
import { translate } from '../src/locale.mjs';

await fs.mkdir('.test-output', { recursive: true });
const directory = await fs.mkdtemp(path.resolve('.test-output/ui-test-'));
await fs.writeFile(path.join(directory, 'package.json'), '{"type":"module"}\n');
const output = path.join(directory, 'client.mjs');
after(() => fs.rm(directory, { recursive: true, force: true }));
await build({ entryPoints: ['src/client.jsx'], outfile: output, bundle: true, platform: 'node', format: 'esm', external: ['react'], loader: { '.css': 'text' }, logLevel: 'silent' });
const { HostSwitcher } = await import(pathToFileURL(output));

async function mount(t, fail = false, locale = 'zh', wide = true) {
  const dom = new JSDOM('<div id="frame"><div id="local"><textarea>local draft</textarea></div><div id="preexisting" inert></div><footer><button id="settings">Settings</button><div id="root"></div></footer><div data-shell-overlay></div></div>', { url: 'http://127.0.0.1:1234' });
  const saved = Object.fromEntries(['window', 'document', 'navigator', 'HTMLElement', 'IS_REACT_ACT_ENVIRONMENT'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries({ window: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  const { createRoot } = await import('react-dom/client');
  dom.window.HTMLElement.prototype.showPopover = function () { this.dataset.popoverOpen = ''; };
  dom.window.HTMLElement.prototype.hidePopover = function () { delete this.dataset.popoverOpen; };
  const calls = [], releases = []; let loads = 0;
  const createElement = document.createElement.bind(document);
  document.createElement = (tag, ...args) => {
    const element = createElement(tag, ...args);
    if (tag === 'button') element.getBoundingClientRect = () => element.closest('.dsh-host-switcher-bar')
      ? { left: 880, top: 42, bottom: 74 } : { left: 180, top: 704, bottom: 736 };
    if (tag === 'webview') {
      element.getURL = () => 'http://127.0.0.1:3456/';
      element.loadURL = async () => { loads++; queueMicrotask(() => element.dispatchEvent(new dom.window.Event('dom-ready'))); };
      queueMicrotask(() => element.dispatchEvent(new dom.window.Event('dom-ready')));
    }
    return element;
  };
  let state = { supported: true, phase: 'idle', settings: { distro: 'Ubuntu', user: '', command: 'dsh' }, error: null, instanceId: null };
  const api = async endpoint => {
    calls.push(endpoint);
    if (endpoint === 'status') return state;
    if (endpoint === 'start') { if (fail) throw new Error('fixture host unavailable'); return state = { ...state, phase: 'running', instanceId: 'one' }; }
    if (endpoint === 'open') return { instanceId: 'one', url: 'http://127.0.0.1:3456/?token=private' };
    if (endpoint === 'distros') return ['Ubuntu'];
    if (endpoint === 'stop') return state = { ...state, phase: 'idle', instanceId: null };
  };
  const bridge = { acquire: async () => ({ lease: 'lease', partition: 'partition' }), release: async id => releases.push(id), onOpenRequested: () => () => {} };
  const model = createClientModel(api, { setTimer: () => 1, clearTimer() {} });
  const root = createRoot(document.getElementById('root'));
  await act(async () => { root.render(React.createElement(HostSwitcher, { model, bridge, wide, t: translate(locale) })); await model.refresh(); });
  t.after(async () => {
    await act(async () => root.unmount()); model.dispose(); dom.window.close();
    for (const [key, descriptor] of Object.entries(saved)) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; }
  });
  const click = async selector => { const element = document.querySelector(selector); assert.ok(element, selector); await act(async () => { element.click(); await new Promise(resolve => setImmediate(resolve)); }); };
  return { model, click, calls, releases, loads: () => loads, root };
}

test('React controls switch complete surfaces and retain the guest without mutating host-owned DOM', async t => {
  const ui = await mount(t);
  assert.equal(document.querySelector('webview'), null); assert.deepEqual(ui.calls, ['status']);
  await ui.click('.dsh-host-switcher-trigger');
  assert.equal(document.querySelector('[role="dialog"]').getAttribute('aria-label'), '切换 Host');
  await ui.click('.dsh-host-switcher-choice:nth-of-type(2)');
  assert.equal(ui.model.viewPhase, 'ready'); assert.equal(ui.loads(), 1);
  assert.equal(document.getElementById('local').hasAttribute('inert'), false);
  assert.equal(document.querySelector('.dsh-host-switcher-layer').dataset.popoverOpen, '');
  assert.equal(document.querySelector('.dsh-host-switcher-layer').getAttribute('popover'), 'manual');
  assert.equal(document.querySelector('[data-shell-overlay]').getAttribute('style'), null);
  await ui.click('.dsh-host-switcher-bar .dsh-host-switcher-trigger'); await ui.click('.dsh-host-switcher-choice:nth-of-type(1)');
  assert.equal(document.getElementById('local').hasAttribute('inert'), false);
  assert.equal(document.getElementById('preexisting').hasAttribute('inert'), true);
  assert.equal(document.querySelector('textarea').value, 'local draft');
  await ui.click('.dsh-host-switcher-trigger'); await ui.click('.dsh-host-switcher-choice:nth-of-type(2)');
  assert.equal(ui.loads(), 1); assert.equal(ui.calls.filter(value => value === 'start').length, 1);
  assert.equal(document.body.hasAttribute('data-ds-dark-theme'), false);
  await act(async () => ui.root.unmount()); assert.deepEqual(ui.releases, ['lease']);
});

test('the footer trigger occupies its slot and the menu opens above its own anchor', async t => {
  const ui = await mount(t);
  const trigger = document.querySelector('.dsh-host-switcher-dock .dsh-host-switcher-trigger');
  assert.ok(trigger.closest('footer'));
  assert.notEqual(window.getComputedStyle(trigger.parentElement).position, 'fixed');
  assert.equal(document.querySelector('.dsh-host-switcher-layer').dataset.popoverOpen, undefined);
  await ui.click('.dsh-host-switcher-dock .dsh-host-switcher-trigger');
  const menu = document.querySelector('.dsh-host-switcher-menu');
  assert.equal(menu.style.left, '180px'); assert.equal(menu.style.bottom, '72px');
  assert.equal(menu.style.maxHeight, '684px');
  assert.equal(document.querySelector('.dsh-host-switcher-choices').children.length, 2);
});

test('the collapsed sidebar keeps an accessible compact trigger', async t => {
  await mount(t, false, 'zh', false);
  const trigger = document.querySelector('.dsh-host-switcher-dock .dsh-host-switcher-trigger');
  assert.equal(trigger.dataset.compact, 'true'); assert.equal(trigger.title, '本机');
  assert.match(trigger.getAttribute('aria-label'), /切换 Host.*本机/);
});

test('the Host menu uses the selected DSH locale', async t => {
  const ui = await mount(t, false, 'en');
  assert.match(document.querySelector('.dsh-host-switcher-trigger').textContent, /Local/);
  await ui.click('.dsh-host-switcher-trigger');
  assert.equal(document.querySelector('[role="dialog"]').getAttribute('aria-label'), 'Switch Host');
  assert.match(document.querySelector('.dsh-host-switcher-menu').textContent, /Startup settings/);
  assert.doesNotMatch(document.querySelector('.dsh-host-switcher-menu').textContent, /本机|启动设置/);
});

test('a failed host keeps a visible return-to-local action and exposes a clear retry', async t => {
  const ui = await mount(t, true);
  await ui.click('.dsh-host-switcher-trigger'); await ui.click('.dsh-host-switcher-choice:nth-of-type(2)');
  assert.match(document.querySelector('[role="status"]').textContent, /fixture host unavailable/);
  assert.match(document.querySelector('[role="status"]').textContent, /重试/);
  await ui.click('.dsh-host-switcher-placeholder button'); assert.equal(ui.model.selected, 'local');
  assert.equal(document.getElementById('local').hasAttribute('inert'), false);
});
