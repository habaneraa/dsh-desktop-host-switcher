import test from 'node:test';
import assert from 'node:assert/strict';
import { mountDesktopView } from '../src/desktop-view.mjs';

const tick = () => new Promise(resolve => setImmediate(resolve));
function surface() {
  const attrs = new Map(), loads = [], releases = [], errors = [], external = [];
  let ready = 0;
  class Guest extends EventTarget {
    setAttribute(key, value) { attrs.set(key, value); }
    async loadURL(value) { loads.push(value); this.url = value.split('?')[0]; queueMicrotask(() => this.dispatchEvent(new Event('dom-ready'))); }
    getURL() { return this.url; }
    remove() { this.removed = true; }
    stop() { this.stopped = true; }
  }
  const guest = new Guest(), entry = { instanceId: 'one' };
  const bridge = { acquire: async () => ({ lease: 'lease', partition: 'partition' }), release: async lease => releases.push(lease), onOpenRequested: () => () => {} };
  const adapter = mountDesktopView({ host: { append: () => queueMicrotask(() => {
    const boot = new Event('did-navigate'); boot.url = 'about:blank#lease'; guest.dispatchEvent(boot);
    guest.dispatchEvent(new Event('dom-ready'));
  }) }, entry, bridge, getLaunch: async () => ({ instanceId: 'one', url: 'http://127.0.0.1:3456/?token=private' }),
    onReady: () => ready++, onError: error => errors.push(error), openExternal: value => external.push(value), createElement: () => guest });
  return { adapter, attrs, loads, releases, errors, external, guest, entry, ready: () => ready };
}

test('approved guest boot uses about:blank, retains isolated authentication and never injects code or theme', async () => {
  const view = surface(); await tick();
  assert.equal(view.attrs.get('src'), 'about:blank#lease'); assert.equal(view.attrs.get('partition'), 'partition');
  assert.equal(view.attrs.has('preload'), false); assert.equal(view.attrs.has('disablewebsecurity'), false);
  assert.equal(view.loads.length, 1); assert.equal(view.entry.url, undefined); assert.equal(view.ready(), 1);
  assert.equal(view.errors.length, 0);
  view.adapter.dispose(); view.adapter.dispose(); await tick();
  assert.equal(view.guest.removed, true); assert.deepEqual(view.releases, ['lease']);
});

test('a lease returned after disposal is immediately released without creating a guest', async () => {
  let finish, attached = false;
  const releases = [];
  const view = mountDesktopView({ host: { append: () => { attached = true; } }, entry: { instanceId: 'late' },
    getLaunch: async () => ({ instanceId: 'late', url: 'http://127.0.0.1:3456/?token=private' }),
    bridge: { acquire: () => new Promise(resolve => { finish = resolve; }), release: async id => releases.push(id) }, onReady() {}, onError() {}, openExternal() {} });
  await tick(); view.dispose(); finish({ lease: 'late', partition: 'late' }); await tick();
  assert.equal(attached, false); assert.deepEqual(releases, ['late']);
});

test('disposal before a late authentication response never acquires a container', async () => {
  let finish; let acquired = 0;
  const view = mountDesktopView({ host: {}, entry: { instanceId: 'late' },
    getLaunch: () => new Promise(resolve => { finish = resolve; }),
    bridge: { acquire: async () => { acquired++; } }, onReady() {}, onError() {}, openExternal() {} });
  view.dispose(); finish({ instanceId: 'late', url: 'http://127.0.0.1:3456/?token=private' }); await tick();
  assert.equal(acquired, 0);
});

test('foreign navigation does not leave an active guest with another origin', async () => {
  const view = surface(); await tick();
  const event = new Event('will-navigate', { cancelable: true }); event.url = 'https://example.com/';
  view.guest.dispatchEvent(event); await tick();
  assert.deepEqual(view.external, ['https://example.com/']);
  assert.equal(view.guest.removed, true); assert.deepEqual(view.releases, ['lease']);
  assert.equal(view.errors.length, 1);
  view.adapter.dispose(); assert.equal(view.releases.length, 1);
});

test('guest failures keep diagnostic text credential-free', async () => {
  const view = surface(); await tick();
  const event = new Event('did-fail-load'); event.isMainFrame = true; event.errorCode = -2;
  view.guest.dispatchEvent(event);
  assert.equal(view.errors.length, 1); assert.doesNotMatch(view.errors[0].message, /private/);
  view.adapter.dispose();
});

test('foreign main-frame redirects release the guest without opening a browser', async () => {
  const view = surface(); await tick();
  const frame = new Event('did-redirect-navigation'); frame.url = 'https://example.com/frame'; frame.isMainFrame = false;
  view.guest.dispatchEvent(frame);
  assert.equal(view.guest.removed, undefined);
  const redirect = new Event('did-redirect-navigation'); redirect.url = 'https://example.com/'; redirect.isMainFrame = true;
  view.guest.dispatchEvent(redirect); await tick();
  assert.equal(view.guest.removed, true); assert.deepEqual(view.releases, ['lease']);
  assert.deepEqual(view.external, []); assert.equal(view.errors.length, 1);
});

test('a container setup failure releases the lease it already acquired', async () => {
  const releases = [], errors = [];
  const view = mountDesktopView({ host: {}, entry: { instanceId: 'one' },
    getLaunch: async () => ({ instanceId: 'one', url: 'http://127.0.0.1:3456/?token=private' }),
    bridge: { acquire: async () => ({ lease: 'lease', partition: 'partition' }), release: async id => releases.push(id) },
    createElement: () => { throw new Error('container setup failed'); }, onReady() {}, onError: error => errors.push(error), openExternal() {} });
  await tick();
  assert.deepEqual(releases, ['lease']); assert.equal(errors.length, 1);
  view.dispose(); assert.equal(releases.length, 1);
});
