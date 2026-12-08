#!/usr/bin/env node
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const directory = process.env.DSH_FIXTURE_DIR;
if (directory) fs.writeFileSync(path.join(directory, 'started.json'), JSON.stringify({ pid: process.pid, args: process.argv.slice(2), home: process.env.DSH_HOME }));
if (process.env.DSH_FIXTURE_MODE === 'fail') {
  process.stderr.write('fixture failure http://127.0.0.1:12345/?token=DO-NOT-EXPOSE\n');
  process.exit(7);
}
const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
if (directory) fs.writeFileSync(path.join(directory, 'grandchild.pid'), String(grandchild.pid));
(async () => {
  const args = process.argv.slice(2);
  const patchAt = args.indexOf('--patch');
  if (patchAt < 0) throw new Error('missing identity patch');
  const overlayPath = args[patchAt + 1];
  const overlay = JSON.parse(fs.readFileSync(overlayPath, 'utf8'));
  const pluginPath = overlay.find(row => row.insert)?.insert.find(row => row.id === 'dsh-wsl-host-identity').name;
  const plugin = await import(pathToFileURL(pluginPath));
  let identityRoute;
  plugin.apply({ effect: effect => effect(), webServer: { register(route) { identityRoute = route; return () => {}; } } });
  const server = http.createServer((request, response) => {
    if (new URL(request.url, 'http://127.0.0.1').pathname === identityRoute.path) { identityRoute.handler(request, response); return; }
    if (new URL(request.url, 'http://127.0.0.1').searchParams.get('token') === 'test-secret') {
      response.writeHead(303, { 'set-cookie': 'fixture=session; HttpOnly; SameSite=Strict; Path=/', location: '/' }); response.end(); return;
    }
    response.writeHead(request.headers.cookie === 'fixture=session' ? 200 : 401);
    response.end('fixture DSH');
  });
  process.on('SIGTERM', () => { server.close(); grandchild.kill(); });
  server.listen(0, '127.0.0.1', () => {
    if (process.env.DSH_FIXTURE_MODE === 'slow') return;
    const line = `dsh web: http://127.0.0.1:${server.address().port}/?token=test-secret\n`;
    if (process.env.DSH_FIXTURE_MODE === 'duplicate-token') {
      process.stdout.write(`dsh web: http://127.0.0.1:${server.address().port}/?token=bad&token=bad2\n`);
      setTimeout(() => process.stdout.write(line), 15);
      return;
    }
    process.stdout.write(line.slice(0, 18));
    setTimeout(() => process.stdout.write(line.slice(18)), 15);
  });
})().catch(error => { process.stderr.write(error.stack + '\n'); process.exit(1); });
