import fs from 'node:fs/promises';
import http from 'node:http';
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';

if (!process.argv.includes('--serve')) {
  const result = spawnSync(process.execPath, ['--test', '--test-timeout=15000', 'test/ui.test.mjs'], { stdio: 'inherit' });
  process.exit(result.status || 0);
}
await fs.mkdir('.test-output/ui', { recursive: true });
await build({ entryPoints: ['test/fixtures/ui-harness.jsx'], outfile: '.test-output/ui/app.js', bundle: true, format: 'esm', platform: 'browser', loader: { '.css': 'text' } });
const html = '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>Host Switcher UI preview</title><style>body{margin:0;font:14px system-ui;background:#fff;color:#252930}#frame{height:100vh;display:grid;grid-template-columns:240px 1fr}#local{padding:26px;background:#f5f6f8}main{padding:50px}h1{font-size:24px;font-weight:550}small{color:#858b95}.sample{max-width:540px;margin-top:36px;padding:22px;border:1px solid #e2e5eb;border-radius:12px}textarea{width:100%;height:90px;border:1px solid #e2e5eb;border-radius:8px;padding:12px;box-sizing:border-box;font:inherit}[data-shell-overlay]{position:fixed;inset:0;pointer-events:none}</style><body><div id="frame"><aside id="local"><strong>deepseek HARNESS</strong><p>＋ 新会话</p><hr><p>工作区</p><small>▾ Windows project</small><p>本机对话</p></aside><main><small>UI 开发样例 · 模拟 Host</small><h1>本机 Desktop</h1><p>选择右上角的 Host，继续 WSL 中的工作。</p><div class="sample"><p>本机草稿</p><textarea>这份草稿会在切换后保留。</textarea></div></main><div data-shell-overlay><div id="plugin"></div></div></div><script type="module" src="/app.js"></script></body></html>';
const server = http.createServer(async (request, response) => {
  response.setHeader('content-type', request.url === '/app.js' ? 'text/javascript' : 'text/html; charset=utf-8');
  response.end(request.url === '/app.js' ? await fs.readFile('.test-output/ui/app.js') : html);
});
server.listen(0, '127.0.0.1', () => console.log(`UI preview: http://127.0.0.1:${server.address().port}`));
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close());
