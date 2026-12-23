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
const { HostSwitcher, apply } = await import(pathToFileURL(output));

async function mount(t, fail = false, locale = 'zh', checkInstallation = async () => ({ installed: true, version: '0.2.1-rc.2' })) {
  const dom = new JSDOM('<html data-platform="win32" data-windows-titlebar><body><div id="frame"><aside><button id="sidebar-toggle" data-sidebar-toggle class="fixture_iconButton fixture_toggle">Sidebar</button><button id="new-session" class="fixture_newSession">New session</button></aside><div id="local"><textarea>local draft</textarea></div><div id="preexisting" inert></div><footer><button id="settings">Settings</button></footer><div data-shell-overlay><div id="root"></div></div></div></body></html>', { url: 'dsh-app://app' });
  const saved = Object.fromEntries(['window', 'document', 'location', 'navigator', 'HTMLElement', 'IS_REACT_ACT_ENVIRONMENT'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries({ window: dom.window, document: dom.window.document, location: dom.window.location, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  const { createRoot } = await import('react-dom/client');
  dom.window.HTMLElement.prototype.showPopover = function () { this.dataset.popoverOpen = ''; };
  dom.window.HTMLElement.prototype.hidePopover = function () { delete this.dataset.popoverOpen; };
  const calls = [], releases = [], animations = []; let loads = 0, reducedMotion = false;
  dom.window.matchMedia = query => ({ media: query, matches: reducedMotion });
  dom.window.HTMLElement.prototype.animate = function (keyframes, options) {
    const animation = { element: this, keyframes, options, cancelled: false, cancel() { this.cancelled = true; } };
    animations.push(animation);
    return animation;
  };
  const createElement = document.createElement.bind(document);
  document.createElement = (tag, ...args) => {
    const element = createElement(tag, ...args);
    if (tag === 'button') element.getBoundingClientRect = () => ({ left: 48, right: 120, top: 6, bottom: 34 });
    if (tag === 'webview') {
      element.getURL = () => 'http://127.0.0.1:3456/';
      element.loadURL = async () => { loads++; queueMicrotask(() => element.dispatchEvent(new dom.window.Event('dom-ready'))); };
      queueMicrotask(() => element.dispatchEvent(new dom.window.Event('dom-ready')));
    }
    return element;
  };
  let state = { supported: true, phase: 'idle', settings: { distro: 'Ubuntu', user: '', command: 'dsh' }, error: null, instanceId: null };
  const api = async (endpoint, payload) => {
    calls.push(endpoint);
    if (endpoint === 'status') return state;
    if (endpoint === 'start') { if (fail) throw new Error('fixture host unavailable'); return state = { ...state, phase: 'running', activeSettings: { ...state.settings }, instanceId: 'one' }; }
    if (endpoint === 'open') return { instanceId: 'one', url: 'http://127.0.0.1:3456/?token=private' };
    if (endpoint === 'distros') return ['Ubuntu'];
    if (endpoint === 'installation') return checkInstallation(payload);
    if (endpoint === 'configure') return state = { ...state, settings: payload };
    if (endpoint === 'stop') return state = { ...state, phase: 'idle', activeSettings: null, instanceId: null };
  };
  const bridge = { acquire: async () => ({ lease: 'lease', partition: 'partition' }), release: async id => releases.push(id), onOpenRequested: () => () => {} };
  const model = createClientModel(api, { setTimer: () => 1, clearTimer() {} });
  const root = createRoot(document.getElementById('root'));
  await act(async () => { root.render(React.createElement(HostSwitcher, { model, bridge, t: translate(locale) })); await model.refresh(); });
  t.after(async () => {
    await act(async () => root.unmount()); model.dispose(); dom.window.close();
    for (const [key, descriptor] of Object.entries(saved)) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; }
  });
  const click = async selector => { const element = document.querySelector(selector); assert.ok(element, selector); await act(async () => { element.click(); await new Promise(resolve => setImmediate(resolve)); }); };
  return { model, bridge, click, calls, releases, animations, setReducedMotion: value => { reducedMotion = value; }, loads: () => loads, root };
}

test('React controls switch complete surfaces and retain the guest without mutating host-owned DOM', async t => {
  const ui = await mount(t);
  assert.equal(document.querySelector('webview'), null); assert.deepEqual(ui.calls, ['status']);
  const trigger = document.querySelector('.dsh-host-switcher-trigger');
  await ui.click('.dsh-host-switcher-trigger');
  assert.equal(document.querySelector('[role="dialog"]').getAttribute('aria-label'), '切换 Host');
  await ui.click('.dsh-host-switcher-choice:nth-of-type(2)');
  assert.equal(ui.model.viewPhase, 'ready'); assert.equal(ui.loads(), 1);
  assert.equal(document.querySelector('.dsh-host-switcher-surface').hasAttribute('inert'), false);
  assert.equal(document.getElementById('local').hasAttribute('inert'), false);
  assert.equal(document.querySelector('.dsh-host-switcher-layer').dataset.popoverOpen, '');
  assert.equal(document.querySelector('.dsh-host-switcher-layer').getAttribute('popover'), 'manual');
  assert.equal(document.querySelector('[data-shell-overlay]').getAttribute('style'), null);
  assert.equal(document.querySelectorAll('.dsh-host-switcher-trigger').length, 1);
  assert.equal(document.querySelector('.dsh-host-switcher-trigger'), trigger);
  assert.equal(document.querySelector('.dsh-host-switcher-bar'), null);
  assert.equal(trigger.title, 'WSL');
  await ui.click('.dsh-host-switcher-trigger'); await ui.click('.dsh-host-switcher-choice:nth-of-type(1)');
  assert.equal(document.querySelector('.dsh-host-switcher-surface').hasAttribute('inert'), true);
  assert.equal(document.getElementById('local').hasAttribute('inert'), false);
  assert.equal(document.getElementById('preexisting').hasAttribute('inert'), true);
  assert.equal(document.querySelector('textarea').value, 'local draft');
  await ui.click('.dsh-host-switcher-trigger'); await ui.click('.dsh-host-switcher-choice:nth-of-type(2)');
  assert.equal(ui.loads(), 1); assert.equal(ui.calls.filter(value => value === 'start').length, 1);
  assert.equal(document.body.hasAttribute('data-ds-dark-theme'), false);
  await act(async () => ui.root.unmount()); assert.deepEqual(ui.releases, ['lease']);
});

test('host changes blur only the main window and cancel interrupted animations without reloading the guest', async t => {
  const ui = await mount(t);
  const overlay = document.querySelector('.dsh-host-switcher-transition');
  assert.equal(overlay.getAttribute('aria-hidden'), 'true');
  assert.equal(overlay.closest('.dsh-host-switcher-layer').dataset.popoverOpen, '');
  const style = window.getComputedStyle(overlay);
  assert.equal(style.position, 'fixed');
  assert.equal(style.inset, 'var(--dsh-windows-titlebar-height, 0px) 0 0');
  assert.equal(style.pointerEvents, 'none');
  assert.equal(style.opacity, '0');
  assert.equal(ui.animations.length, 0);
  await ui.click('.dsh-host-switcher-trigger');
  await ui.click('.dsh-host-switcher-choice:nth-of-type(1)');
  assert.equal(ui.animations.length, 0);
  await ui.click('.dsh-host-switcher-trigger');
  await ui.click('.dsh-host-switcher-choice:nth-of-type(2)');
  assert.equal(ui.animations.length, 1);
  const first = ui.animations[0];
  assert.equal(first.element, overlay);
  assert.deepEqual(first.keyframes, [{ backdropFilter: 'blur(16px)', opacity: 1 }, { backdropFilter: 'blur(0px)', opacity: 0 }]);
  assert.deepEqual(first.options, { duration: 300, easing: 'ease-out' });
  await act(async () => ui.model.refresh());
  await ui.click('.dsh-host-switcher-trigger');
  await ui.click('.dsh-host-switcher-choice:nth-of-type(2)');
  assert.equal(ui.animations.length, 1);
  await act(async () => ui.model.local());
  assert.equal(first.cancelled, true);
  assert.equal(ui.animations.length, 2);
  await act(async () => ui.model.wsl());
  assert.equal(ui.animations[1].cancelled, true);
  assert.equal(ui.animations.length, 3);
  assert.equal(ui.loads(), 1);
  await act(async () => ui.root.unmount());
  assert.equal(ui.animations[2].cancelled, true);
});

test('reduced motion skips blur animations in both switch directions', async t => {
  const ui = await mount(t);
  ui.setReducedMotion(true);
  await ui.click('.dsh-host-switcher-trigger');
  await ui.click('.dsh-host-switcher-choice:nth-of-type(2)');
  assert.equal(ui.model.selected, 'wsl');
  await act(async () => ui.model.local());
  assert.equal(ui.model.selected, 'local');
  assert.equal(ui.animations.length, 0);
  ui.setReducedMotion(false);
  await act(async () => ui.model.wsl());
  assert.equal(ui.animations.length, 1);
});

test('native popover dismissal synchronizes React state and the next click reopens the menu', async t => {
  const ui = await mount(t);
  await ui.click('.dsh-host-switcher-trigger');
  const menu = document.querySelector('.dsh-host-switcher-menu');
  const closed = new window.Event('toggle');
  Object.defineProperty(closed, 'newState', { value: 'closed' });
  Object.defineProperty(closed, 'oldState', { value: 'open' });
  await act(async () => { menu.dispatchEvent(closed); });
  assert.equal(document.querySelector('.dsh-host-switcher-menu'), null);
  assert.equal(document.querySelector('.dsh-host-switcher-trigger').getAttribute('aria-expanded'), 'false');
  await ui.click('.dsh-host-switcher-trigger');
  assert.ok(document.querySelector('.dsh-host-switcher-menu'));
});

test('the titlebar trigger stays in the shell overlay and opens its menu below the same anchor in both hosts', async t => {
  const ui = await mount(t);
  const trigger = document.querySelector('.dsh-host-switcher-dock .dsh-host-switcher-trigger');
  assert.ok(trigger.closest('[data-shell-overlay]'));
  assert.equal(window.getComputedStyle(trigger.parentElement).position, 'fixed');
  assert.equal(window.getComputedStyle(document.documentElement).getPropertyValue('--dsh-host-switcher-left'), '48px');
  assert.equal(document.querySelector('.dsh-host-switcher-layer').dataset.popoverOpen, '');
  await ui.click('.dsh-host-switcher-dock .dsh-host-switcher-trigger');
  const menu = document.querySelector('.dsh-host-switcher-menu');
  assert.equal(menu.style.left, ''); assert.equal(menu.style.top, '42px');
  assert.equal(menu.style.maxHeight, '714px');
  assert.equal(document.querySelector('.dsh-host-switcher-choices').children.length, 2);
  await ui.click('.dsh-host-switcher-choice:nth-of-type(2)');
  await ui.click('.dsh-host-switcher-trigger');
  assert.equal(document.querySelector('.dsh-host-switcher-menu').style.top, '42px');
  assert.equal(document.querySelector('.dsh-host-switcher-menu').style.left, '');
});

test('sidebar collapse keeps the full titlebar button and its accessible label', async t => {
  await mount(t);
  const trigger = document.querySelector('.dsh-host-switcher-dock .dsh-host-switcher-trigger');
  assert.equal(window.getComputedStyle(document.documentElement).getPropertyValue('--dsh-host-switcher-left'), '48px');
  assert.equal(window.getComputedStyle(document.documentElement).getPropertyValue('--dsh-windows-menu-start'), '128px');
  document.getElementById('frame').dataset.sidebarCollapsed = 'true';
  assert.equal(trigger.dataset.compact, undefined); assert.equal(trigger.title, '本机');
  assert.match(trigger.getAttribute('aria-label'), /切换 Host.*本机/);
  assert.equal(document.documentElement.style.getPropertyValue('--dsh-windows-menu-start'), '');
  assert.equal(window.getComputedStyle(document.documentElement).getPropertyValue('--dsh-windows-menu-start'), '164px');
  assert.equal(window.getComputedStyle(document.documentElement).getPropertyValue('--dsh-host-switcher-left'), '84px');
  delete document.getElementById('frame').dataset.sidebarCollapsed;
  assert.equal(window.getComputedStyle(document.documentElement).getPropertyValue('--dsh-host-switcher-left'), '48px');
  assert.equal(window.getComputedStyle(document.documentElement).getPropertyValue('--dsh-windows-menu-start'), '128px');
  assert.equal(trigger.querySelector('.dsh-host-switcher-chevron'), null);
  assert.equal(trigger.querySelector('.dsh-host-switcher-dot'), null);
  assert.equal(window.getComputedStyle(trigger).borderStyle, 'none');
});

test('remote Hosts hide Desktop navigation during startup, running and failure, and returning local restores the saved sidebar layout', async t => {
  const ui = await mount(t);
  const frame = document.getElementById('frame');
  const toggle = document.getElementById('sidebar-toggle'), newSession = document.getElementById('new-session');
  const assertNavigation = (visible, left, menuStart) => {
    for (const button of [toggle, newSession]) assert.equal(window.getComputedStyle(button).display === 'none', !visible);
    const style = window.getComputedStyle(document.documentElement);
    assert.equal(style.getPropertyValue('--dsh-host-switcher-left'), left);
    assert.equal(style.getPropertyValue('--dsh-windows-menu-start'), menuStart);
  };
  assertNavigation(true, '48px', '128px');
  frame.dataset.sidebarCollapsed = 'true';
  assertNavigation(true, '84px', '164px');
  for (const phase of ['starting', 'running', 'error']) {
    await act(async () => { ui.model.selected = 'wsl'; ui.model.state.phase = phase; ui.model.emit(); });
    assertNavigation(false, '12px', '92px');
    assert.equal(frame.dataset.sidebarCollapsed, 'true');
    await act(async () => ui.model.local());
    assertNavigation(true, '84px', '164px');
  }
  delete frame.dataset.sidebarCollapsed;
  await act(async () => { ui.model.selected = 'wsl'; ui.model.emit(); });
  assertNavigation(false, '12px', '92px');
  await act(async () => ui.model.local());
  assertNavigation(true, '48px', '128px');
  await act(async () => { ui.model.selected = 'wsl'; ui.model.emit(); });
  await act(async () => ui.root.unmount());
  for (const button of [toggle, newSession]) assert.notEqual(window.getComputedStyle(button).display, 'none');
  assert.equal(window.getComputedStyle(document.documentElement).getPropertyValue('--dsh-host-switcher-left'), '');
});

test('Escape and WSL focus boundaries return focus to the shared button; unloading restores menu geometry', async t => {
  const ui = await mount(t);
  const trigger = document.querySelector('.dsh-host-switcher-trigger');
  await ui.click('.dsh-host-switcher-trigger'); await ui.click('.dsh-host-switcher-choice:nth-of-type(2)');
  assert.equal(document.activeElement, trigger);
  await ui.click('.dsh-host-switcher-trigger');
  await act(async () => document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' })));
  assert.equal(document.querySelector('.dsh-host-switcher-menu'), null);
  assert.equal(document.activeElement, trigger);
  await act(async () => document.querySelector('.dsh-host-switcher-focus-guard').focus());
  assert.equal(document.activeElement, trigger);
  await act(async () => ui.root.unmount());
  assert.equal(window.getComputedStyle(document.documentElement).getPropertyValue('--dsh-windows-menu-start'), '');
});

test('the Windows client registers into shell.overlay and releases its registration on disposal', async t => {
  const ui = await mount(t);
  window.dshDesktop = { browser: ui.bridge };
  Object.defineProperty(globalThis, 'location', { value: { origin: 'dsh-app://app' }, configurable: true });
  const effects = [], registrations = [];
  const ctx = {
    connection: { rpc: { call: async () => ({ ok: true, value: { supported: true, phase: 'idle', settings: {} } }) } },
    locale: { register: () => () => {}, bind: () => translate() },
    slots: {
      inject(slot, callback) { assert.equal(slot, 'shell.overlay'); effects.push(callback()); },
      register(options) { registrations.push(options); return () => registrations.pop(); },
    },
    effect(callback) { effects.push(callback()); },
    on() { return () => {}; },
  };
  apply(ctx);
  assert.equal(registrations.length, 1);
  assert.equal(registrations[0].name, 'shell.overlay');
  for (const dispose of effects.reverse()) dispose();
  assert.equal(registrations.length, 0);
});

test('the Host menu uses the selected DSH locale', async t => {
  const ui = await mount(t, false, 'en');
  assert.match(document.querySelector('.dsh-host-switcher-trigger').textContent, /Local/);
  await ui.click('.dsh-host-switcher-trigger');
  assert.equal(document.querySelector('[role="dialog"]').getAttribute('aria-label'), 'Switch Host');
  assert.match(document.querySelector('.dsh-host-switcher-menu').textContent, /WSL startup settings/);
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

test('the borderless titlebar has no status dot or arrow; WSL status has its own menu footer', async t => {
  const ui = await mount(t);
  const trigger = document.querySelector('.dsh-host-switcher-trigger');
  assert.equal(trigger.querySelectorAll('svg').length, 1);
  assert.equal(trigger.querySelector('.dsh-host-switcher-dot'), null);
  await ui.click('.dsh-host-switcher-trigger');
  assert.equal(document.querySelector('.dsh-host-switcher-runtime .dsh-host-switcher-dot').dataset.state, 'idle');
  await ui.click('.dsh-host-switcher-choice:nth-of-type(2)');
  await ui.click('.dsh-host-switcher-trigger');
  assert.equal(document.querySelector('.dsh-host-switcher-runtime .dsh-host-switcher-dot').dataset.state, 'running');
  assert.equal(trigger.querySelector('.dsh-host-switcher-dot'), null);
});

test('launch settings contain dsh by default and display the version for their current draft without saving or starting', async t => {
  const inspected = [];
  const ui = await mount(t, false, 'zh', async settings => { inspected.push(settings); return { installed: true, version: '0.2.1-rc.2' }; });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  ui.model.state.settings.command = '';
  await ui.click('.dsh-host-switcher-trigger');
  await ui.click('.dsh-host-switcher-settings-toggle');
  assert.equal(document.querySelector('input[name="command"]').value, 'dsh');
  assert.match(document.querySelector('.dsh-host-switcher-installation').textContent, /正在检查/);
  await act(async () => { t.mock.timers.tick(400); await new Promise(resolve => setImmediate(resolve)); });
  assert.match(document.querySelector('.dsh-host-switcher-installation').textContent, /0\.2\.1-rc\.2/);
  assert.deepEqual(inspected, [{ distro: 'Ubuntu', user: '', command: 'dsh' }]);
  assert.equal(ui.calls.includes('start'), false); assert.equal(ui.calls.includes('configure'), false);
});

test('settings can be edited and saved while WSL runs without stopping or replacing its page', async t => {
  const ui = await mount(t);
  ui.model.distros = async () => ['Ubuntu', 'Debian'];
  await ui.click('.dsh-host-switcher-trigger'); await ui.click('.dsh-host-switcher-choice:nth-of-type(2)');
  const entry = ui.model.entry;
  await ui.click('.dsh-host-switcher-trigger'); await ui.click('.dsh-host-switcher-settings-toggle');
  const settingsHelp = document.querySelector('.dsh-host-switcher-settings-heading [role="tooltip"]');
  assert.match(settingsHelp.textContent, /修改设置时，运行中的 WSL DSH 保持不变，设置在下次启动时生效。/);
  assert.equal(document.querySelector('.dsh-host-switcher-next-start'), null);
  const distro = document.querySelector('select[name="distro"]');
  assert.equal(distro.disabled, false);
  await act(async () => { distro.value = 'Debian'; distro.dispatchEvent(new window.Event('change', { bubbles: true })); });
  await ui.click('.dsh-host-switcher-settings-toggle'); await ui.click('.dsh-host-switcher-settings-toggle');
  assert.equal(document.querySelector('select[name="distro"]').value, 'Debian');
  document.querySelector('.dsh-host-switcher-settings-actions button[type="submit"]').focus();
  await ui.click('.dsh-host-switcher-settings-actions button[type="submit"]');
  assert.equal(ui.model.state.settings.distro, 'Debian'); assert.equal(ui.model.state.activeSettings.distro, 'Ubuntu');
  assert.equal(ui.model.entry, entry); assert.equal(ui.loads(), 1); assert.equal(ui.calls.includes('stop'), false);
  assert.equal(document.querySelector('.dsh-host-switcher-choice:nth-of-type(2)').textContent.trim(), 'WSL');
  assert.equal(document.querySelector('.dsh-host-switcher-settings-toggle').textContent.includes('Debian'), false);
  assert.match(document.querySelector('.dsh-host-switcher-saved').textContent, /设置已保存/);
  assert.equal(document.activeElement, document.querySelector('.dsh-host-switcher-settings-toggle'));
  await ui.click('.dsh-host-switcher-settings-toggle');
  const changed = document.querySelector('select[name="distro"]');
  await act(async () => { changed.value = ''; changed.dispatchEvent(new window.Event('change', { bubbles: true })); });
  await ui.click('.dsh-host-switcher-settings-actions button[type="button"]');
  await ui.click('.dsh-host-switcher-settings-toggle');
  assert.equal(document.querySelector('select[name="distro"]').value, 'Debian');
  await ui.click('.dsh-host-switcher-stop');
  assert.equal(document.querySelector('.dsh-host-switcher-choice:nth-of-type(2)').textContent.trim(), 'WSL');
});

test('startup and stop operations leave startup settings editable', async t => {
  const ui = await mount(t);
  await ui.click('.dsh-host-switcher-trigger');
  for (const phase of ['starting', 'running', 'stopping']) {
    await act(async () => { ui.model.state.phase = phase; ui.model.busy = true; ui.model.operation = phase === 'stopping' ? 'stop' : 'start'; ui.model.emit(); });
    await ui.click('.dsh-host-switcher-settings-toggle');
    assert.equal(document.querySelector('.dsh-host-switcher-settings-toggle').getAttribute('aria-expanded'), 'true');
    assert.equal(document.querySelector('input[name="command"]').disabled, false);
    assert.equal(document.querySelector('select[name="distro"]').disabled, false);
    assert.equal(document.querySelector('.dsh-host-switcher-settings-actions button[type="submit"]').disabled, false);
    await ui.click('.dsh-host-switcher-settings-toggle');
  }
});

test('a changed default target must pass its own installation check or be switched off', async t => {
  const ui = await mount(t, false, 'zh', async ({ distro }) => ({ installed: !!distro, version: distro ? '0.3.0-rc.1' : null }));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await ui.click('.dsh-host-switcher-trigger'); await ui.click('.dsh-host-switcher-settings-toggle');
  await act(async () => t.mock.timers.tick(400));
  await ui.click('[role="switch"]');
  const save = document.querySelector('button[type="submit"]');
  assert.equal(save.disabled, false);
  const distro = document.querySelector('select[name="distro"]');
  await act(async () => { distro.value = ''; distro.dispatchEvent(new window.Event('change', { bubbles: true })); });
  assert.equal(save.disabled, true);
  await act(async () => t.mock.timers.tick(400));
  assert.equal(save.disabled, true);
  await ui.click('[role="switch"]'); assert.equal(save.disabled, false);
});

test('changing the draft discards an old installation response and distinguishes missing DSH from check failures', async t => {
  let finish;
  const inspected = [];
  const ui = await mount(t, false, 'zh', settings => {
    inspected.push(settings);
    if (settings.distro === 'Ubuntu') return new Promise(resolve => { finish = resolve; });
    if (!settings.distro) return Promise.resolve({ installed: false, version: null });
    return Promise.reject(new Error('fixture WSL failure'));
  });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await ui.click('.dsh-host-switcher-trigger'); await ui.click('.dsh-host-switcher-settings-toggle');
  await act(async () => { t.mock.timers.tick(400); await new Promise(resolve => setImmediate(resolve)); });
  const distro = document.querySelector('select[name="distro"]');
  await act(async () => { distro.value = ''; distro.dispatchEvent(new window.Event('change', { bubbles: true })); });
  await act(async () => { t.mock.timers.tick(400); await new Promise(resolve => setImmediate(resolve)); });
  assert.match(document.querySelector('.dsh-host-switcher-installation').textContent, /未安装或找不到/);
  await act(async () => finish({ installed: true, version: 'outdated-version' }));
  assert.doesNotMatch(document.querySelector('.dsh-host-switcher-installation').textContent, /outdated-version/);
  assert.equal(ui.model.state.settings.distro, 'Ubuntu');
  assert.equal(inspected.at(-1).distro, '');
  await ui.click('.dsh-host-switcher-settings-toggle');
  await ui.click('.dsh-host-switcher-settings-toggle');
  ui.model.installation = async () => { throw new Error('fixture WSL failure'); };
  await act(async () => { t.mock.timers.tick(400); await new Promise(resolve => setImmediate(resolve)); });
  assert.match(document.querySelector('.dsh-host-switcher-installation').textContent, /检查失败/);
  assert.match(document.querySelector('.dsh-host-switcher-installation').title, /fixture WSL failure/);
});
