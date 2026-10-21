import test from 'node:test';
import assert from 'node:assert/strict';
import { registerRoutes, API } from '../src/routes.mjs';

test('management operations use exact authenticated DSH fetch routes and reject malformed envelopes', async () => {
  const registrations = [], removed = [], calls = [];
  const connection = { fetch: { register: route => { registrations.push(route); return () => removed.push(route.path); } } };
  const launcher = { initialized: Promise.resolve(), snapshot: () => ({ phase: 'idle' }),
    distros: () => ['Ubuntu'], configure: payload => { calls.push(['configure', payload]); return {}; },
    start: async () => { calls.push(['start']); }, open: () => ({ url: 'ephemeral' }), stop: async () => { calls.push(['stop']); } };
  const dispose = registerRoutes(connection, launcher);
  assert.deepEqual(registrations.map(route => route.path), ['status', 'distros', 'configure', 'start', 'open', 'stop'].map(name => `/api/${API}/${name}`));
  const route = registrations[2];
  const request = body => new Request('http://127.0.0.1' + route.path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const value = { type: 'client-request', rpcId: '1', method: `${API}/configure`, payload: { distro: 'Ubuntu' } };
  assert.equal((await (await route.fetch(request(value))).json()).result.ok, true);
  assert.deepEqual(calls, [['configure', { distro: 'Ubuntu' }]]);
  for (const body of [{ ...value, method: `${API}/stop` }, { ...value, payload: [] }, { ...value, type: 'other' }]) {
    assert.equal((await (await route.fetch(request(body))).json()).result.ok, false);
  }
  assert.equal(calls.length, 1);
  const start = registrations[3];
  assert.equal((await (await start.fetch(request({ ...value, method: `${API}/start`, payload: {} }))).json()).result.ok, true);
  assert.deepEqual(calls.at(-1), ['start']);
  await dispose(); assert.equal(removed.length, 6);
});
