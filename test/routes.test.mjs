import test from 'node:test';
import assert from 'node:assert/strict';
import { registerRoutes, API } from '../src/routes.mjs';

test('management operations use exact authenticated DSH fetch routes and reject malformed envelopes', async () => {
  const registrations = [], removed = [], calls = [];
  const connection = { fetch: { register: route => { registrations.push(route); return () => removed.push(route.path); } } };
  const launcher = { initialized: Promise.resolve(), snapshot: () => ({ phase: 'idle' }),
    distros: () => ['Ubuntu'], configure: payload => { calls.push(['configure', payload]); return {}; },
    installation: payload => { calls.push(['installation', payload]); return { installed: true, version: '0.2.1-rc.2' }; },
    start: async () => { calls.push(['start']); }, open: () => ({ url: 'ephemeral' }), stop: async () => { calls.push(['stop']); } };
  const dispose = registerRoutes(connection, launcher);
  assert.deepEqual(registrations.map(route => route.path), ['status', 'distros', 'configure', 'installation', 'start', 'open', 'stop'].map(name => `/api/${API}/${name}`));
  const route = registrations[2];
  const request = body => new Request('http://127.0.0.1' + route.path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const value = { type: 'client-request', rpcId: '1', method: `${API}/configure`, payload: { distro: 'Ubuntu' } };
  assert.equal((await (await route.fetch(request(value))).json()).result.ok, true);
  assert.deepEqual(calls, [['configure', { distro: 'Ubuntu' }]]);
  for (const body of [{ ...value, method: `${API}/stop` }, { ...value, payload: [] }, { ...value, type: 'other' }]) {
    assert.equal((await (await route.fetch(request(body))).json()).result.ok, false);
  }
  assert.equal(calls.length, 1);
  const installation = registrations[3];
  const payload = { distro: 'Other', user: 'dev', command: '/home/dev/dsh' };
  const checked = await (await installation.fetch(request({ ...value, method: `${API}/installation`, payload }))).json();
  assert.deepEqual(checked.result.value, { installed: true, version: '0.2.1-rc.2' });
  assert.deepEqual(calls.at(-1), ['installation', payload]);
  const start = registrations[4];
  assert.equal((await (await start.fetch(request({ ...value, method: `${API}/start`, payload: {} }))).json()).result.ok, true);
  assert.deepEqual(calls.at(-1), ['start']);
  launcher.start = () => Promise.reject(new Error('正在停止或保存设置，请稍后重试。'));
  const rejected = await (await start.fetch(request({ ...value, method: `${API}/start`, payload: {} }))).json();
  assert.equal(rejected.result.ok, false);
  assert.match(rejected.result.error.message, /正在停止或保存设置/);
  launcher.start = () => new Promise(() => {});
  assert.equal((await (await start.fetch(request({ ...value, method: `${API}/start`, payload: {} }))).json()).result.ok, true);
  await dispose(); assert.equal(removed.length, 7);
});
