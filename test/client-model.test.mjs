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
  assert.deepEqual(calls, ['status', 'start', 'status', 'open']);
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

test('stopping invalidates a late open response, and page errors can be retried without messages being replayed', async t => {
  let finish;
  const { model, calls } = setup(t, { open: () => new Promise(resolve => { finish = resolve; }) });
  const starting = model.wsl();
  while (!finish) await new Promise(resolve => setImmediate(resolve));
  await model.stop(); finish({ instanceId: 'one', url: 'http://127.0.0.1:3456/?token=secret' }); await starting;
  assert.equal(model.selected, 'local'); assert.equal(model.entry, null); assert.equal(model.busy, false);
  assert.ok(calls.includes('stop')); assert.ok(!calls.some(value => /prompt|theme|session/.test(value)));
});

test('a status response started before stop cannot restore a stale running state', async t => {
  let finish;
  const { model } = setup(t, { status: () => new Promise(resolve => { finish = resolve; }) });
  const pending = model.refresh();
  await model.stop();
  finish({ ...idle(), phase: 'running', instanceId: 'stale' });
  await pending;
  assert.equal(model.state.phase, 'idle'); assert.equal(model.entry, null);
});
