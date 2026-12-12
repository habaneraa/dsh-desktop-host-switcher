import test from 'node:test';
import assert from 'node:assert/strict';
import { createClientModel } from '../src/client-model.mjs';

const idle = () => ({ supported: true, phase: 'idle', settings: { distro: 'Ubuntu', user: '', command: 'dsh' }, instanceId: null });
function setup(t, custom = {}) {
  let state = idle(); const calls = [];
  const api = async (endpoint, payload) => {
    calls.push(endpoint);
    if (custom[endpoint]) return custom[endpoint](payload);
    if (endpoint === 'status') return state;
    if (endpoint === 'start') return state = { ...state, phase: 'running', instanceId: 'one' };
    if (endpoint === 'open') return { instanceId: 'one', url: 'http://127.0.0.1:3456/?token=secret' };
    if (endpoint === 'stop') return state = idle();
  };
  const model = createClientModel(api, { setTimer: () => 1, clearTimer() {} }); t.after(() => model.dispose());
  return { model, calls, setState: next => { state = next; } };
}

test('boot only reads state; local/WSL switches reuse the existing guest and perform no synchronization', async t => {
  const { model, calls } = setup(t);
  await model.refresh(); assert.deepEqual(calls, ['status']); assert.equal(model.selected, 'local');
  await model.wsl(); const entry = model.entry; model.viewReady(entry);
  model.local(); await model.wsl();
  assert.equal(model.entry, entry); assert.equal(model.viewPhase, 'ready');
  assert.deepEqual(calls, ['status', 'start', 'status']);
});

test('a Host stopped or replaced elsewhere returns the guest to local instead of hanging at startup', async t => {
  const { model, setState } = setup(t);
  for (const next of [idle(), { ...idle(), phase: 'running', instanceId: 'two' }]) {
    await model.wsl(); model.viewReady(model.entry);
    setState(next); await model.refresh();
    assert.equal(model.entry, null); assert.equal(model.selected, 'local');
  }
});

test('reconnecting drops the failed guest before waiting for a new status', async t => {
  const { model } = setup(t);
  await model.wsl(); const old = model.entry;
  model.viewError(old, new Error('failed'));
  const retry = model.wsl();
  model.viewReady(old);
  assert.equal(model.entry, null); assert.equal(model.viewPhase, 'starting');
  await retry; assert.ok(model.entry); assert.notEqual(model.entry, old);
});

test('returning local during startup leaves the process running without reopening its UI', async t => {
  let finish;
  const { model, setState } = setup(t, { start: () => new Promise(resolve => { finish = resolve; }) });
  const starting = model.wsl(); model.local();
  setState({ ...idle(), phase: 'running', instanceId: 'one' }); finish({ phase: 'starting' });
  await starting; assert.equal(model.selected, 'local'); assert.equal(model.entry, null); assert.equal(model.busy, false);
  await model.wsl(); assert.ok(model.entry);
});

test('a WSL selection following a local selection during startup uses that same start', async t => {
  let finish;
  const { model, calls, setState } = setup(t, { start: () => new Promise(resolve => { finish = resolve; }) });
  const starting = model.wsl(); model.local(); await model.wsl();
  setState({ ...idle(), phase: 'running', instanceId: 'one' }); finish({ phase: 'starting' }); await starting;
  assert.equal(model.selected, 'wsl'); assert.ok(model.entry); assert.equal(calls.filter(value => value === 'start').length, 1);
});

test('stopping invalidates a late authentication response without replaying messages', async t => {
  let finish;
  const { model, calls } = setup(t, { open: () => new Promise(resolve => { finish = resolve; }) });
  await model.wsl();
  const opening = model.open(model.entry);
  while (!finish) await new Promise(resolve => setImmediate(resolve));
  await model.stop(); finish({ instanceId: 'one', url: 'http://127.0.0.1:3456/?token=secret' }); await assert.rejects(opening, /关闭/);
  assert.equal(model.selected, 'local'); assert.equal(model.entry, null); assert.equal(model.busy, false);
  assert.ok(calls.includes('stop')); assert.ok(!calls.some(value => /prompt|theme|session/.test(value)));
});

test('slot remounts can request fresh authentication without storing a token in view state', async t => {
  const { model, calls } = setup(t);
  await model.wsl();
  const entry = model.entry;
  assert.deepEqual(entry, { instanceId: 'one' });
  assert.ok((await model.open(entry)).url);
  assert.ok((await model.open(entry)).url);
  assert.equal(calls.filter(value => value === 'open').length, 2);
  assert.equal(entry.url, undefined);
});

test('a status response started before stop cannot restore a stale running state', async t => {
  let finish;
  const { model } = setup(t, { status: () => finish ? idle() : new Promise(resolve => { finish = resolve; }) });
  const pending = model.refresh();
  await model.stop();
  finish({ ...idle(), phase: 'running', instanceId: 'stale' });
  await pending;
  assert.equal(model.state.phase, 'idle'); assert.equal(model.entry, null);
});

test('selecting WSL ignores the menu status request captured before start', async t => {
  let finish, requests = 0;
  const { model, calls } = setup(t, { status: () => {
    if (++requests === 2) return new Promise(resolve => { finish = resolve; });
    return requests === 1 ? idle() : { ...idle(), phase: 'running', instanceId: 'one' };
  } });
  await model.refresh();
  const menu = model.refresh();
  await model.wsl();
  finish(idle()); await menu;
  assert.equal(model.state.phase, 'running'); assert.equal(model.entry.instanceId, 'one');
  assert.equal(model.viewPhase, 'loading'); assert.equal(model.error, null);
  assert.equal(calls.filter(value => value === 'start').length, 1);
});

test('a status request captured before configure cannot restore old settings', async t => {
  let finish;
  const settings = { distro: 'Other', user: 'dev', command: '/usr/bin/dsh' };
  const { model } = setup(t, { status: () => finish ? { ...idle(), settings } : new Promise(resolve => { finish = resolve; }),
    configure: () => ({ ...idle(), settings }) });
  const pending = model.refresh();
  await model.configure(settings);
  finish(idle()); await pending;
  assert.deepEqual(model.state.settings, settings);
});

test('a delayed configure snapshot cannot restore a stopped Host', async t => {
  let finishConfigure, state = { ...idle(), phase: 'running', instanceId: 'one' };
  const model = createClientModel(async (endpoint, settings) => {
    if (endpoint === 'status') return state;
    if (endpoint === 'configure') {
      state = { ...state, settings };
      const snapshot = state;
      return new Promise(resolve => { finishConfigure = () => resolve(snapshot); });
    }
    if (endpoint === 'stop') return state = { ...state, phase: 'idle', instanceId: null };
  }, { setTimer: () => 1, clearTimer() {} });
  t.after(() => model.dispose());
  await model.refresh();
  const saving = model.configure({ ...idle().settings, distro: 'Debian' });
  await model.stop(); finishConfigure(); await saving;
  assert.equal(model.state.phase, 'idle'); assert.equal(model.state.instanceId, null);
  assert.equal(model.state.settings.distro, 'Debian');
});

test('a delayed stop snapshot cannot restore settings from before a save', async t => {
  let finishStop, state = { ...idle(), phase: 'running', instanceId: 'one' };
  const model = createClientModel(async (endpoint, settings) => {
    if (endpoint === 'status') return state;
    if (endpoint === 'configure') return state = { ...state, settings };
    if (endpoint === 'stop') {
      state = { ...state, phase: 'idle', instanceId: null };
      const snapshot = state;
      return new Promise(resolve => { finishStop = () => resolve(snapshot); });
    }
  }, { setTimer: () => 1, clearTimer() {} });
  t.after(() => model.dispose());
  await model.refresh();
  const stopping = model.stop();
  await model.configure({ ...idle().settings, distro: 'Debian' });
  finishStop(); await stopping;
  assert.equal(model.state.phase, 'idle'); assert.equal(model.state.instanceId, null);
  assert.equal(model.state.settings.distro, 'Debian');
});

test('saving preferences keeps polling the running Host and preserves runtime errors', async t => {
  let poll, state = { ...idle(), phase: 'running', instanceId: 'one', error: 'runtime diagnostic' };
  const model = createClientModel(async (endpoint, settings) => {
    if (endpoint === 'configure') state = { ...state, settings };
    return state;
  }, { setTimer(callback) { poll = callback; return 1; }, clearTimer() { poll = null; } });
  t.after(() => model.dispose());
  await model.refresh();
  await model.configure({ ...state.settings, distro: 'Debian' });
  assert.equal(typeof poll, 'function'); assert.equal(model.error, 'runtime diagnostic');
  state = { ...state, error: null }; model.viewPhase = 'error'; model.error = 'Guest connection failed';
  await model.configure(state.settings);
  assert.equal(model.error, 'Guest connection failed');
  state = { ...state, phase: 'error', instanceId: null, error: 'Host exited' };
  poll(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(model.state.phase, 'error'); assert.equal(model.error, 'Host exited');
});
