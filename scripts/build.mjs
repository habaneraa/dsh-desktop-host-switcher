import { build } from 'esbuild';
import fs from 'node:fs/promises';
const result = await build({ entryPoints: ['src/client.jsx'], bundle: true, platform: 'browser', format: 'cjs', target: 'es2022',
  minify: true, write: false, loader: { '.css': 'text' }, external: ['react'], legalComments: 'none' });
const { name } = JSON.parse(await fs.readFile('package.json', 'utf8'));
const output = `window.__ModuleLoader__.load({id:${JSON.stringify(name)},factory:(require)=>{const module={exports:{}};const exports=module.exports;\n${result.outputFiles[0].text}\nreturn module.exports;}});\n`;
if (Buffer.byteLength(output) > 262144) throw new Error('客户端超过 DSH 包大小上限。');
await fs.mkdir('lib', { recursive: true });
await fs.writeFile('lib/client.js', output);
console.log(`Built client: ${Buffer.byteLength(output)} bytes.`);
