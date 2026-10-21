import React from 'react';
import { createRoot } from 'react-dom/client';
import { HostSwitcher } from '../../src/client.jsx';
import { createClientModel } from '../../src/client-model.mjs';
import styles from '../../src/client.css';

document.head.insertAdjacentHTML('beforeend', '<style>' + styles + '</style>');
let state = { supported: true, phase: 'idle', settings: { distro: 'Ubuntu-24.04', user: 'dev', command: 'dsh' }, instanceId: null };
const model = createClientModel(async (endpoint, payload) => {
  if (endpoint === 'status') return state;
  if (endpoint === 'start') { state = { ...state, phase: 'starting' }; setTimeout(() => { state = { ...state, phase: 'running', instanceId: 'preview' }; }, 700); return state; }
  if (endpoint === 'open') return { instanceId: 'preview', url: 'http://127.0.0.1:3456/?token=fixture-only' };
  if (endpoint === 'stop') return state = { ...state, phase: 'idle', instanceId: null };
  if (endpoint === 'configure') return state = { ...state, settings: payload };
  if (endpoint === 'distros') return ['Ubuntu-24.04', 'Debian'];
});
const original = document.createElement.bind(document);
document.createElement = (name, ...args) => {
  if (name !== 'webview') return original(name, ...args);
  const element = original('iframe');
  element.title = '模拟 WSL 页面';
  element.getURL = () => 'http://127.0.0.1:3456/';
  element.loadURL = async () => {
    element.srcdoc = '<style>body{margin:0;font:14px system-ui;color:#dce1e8;background:#171a20;display:grid;grid-template-columns:240px 1fr;height:100vh}aside{padding:26px;background:#1f232b}main{padding:48px}small{color:#8f9aaa}h1{font-size:24px;font-weight:500}.file{padding:24px;border:1px solid #343b47;border-radius:12px;margin-top:35px;max-width:620px}code{color:#96c9a7}</style><aside><strong>deepseek HARNESS</strong><p>＋ 新会话</p><hr><p>工作区</p><small>▾ ~/dev/example</small><p>  项目里的第一段对话</p></aside><main><small>WSL UI 开发样例 · 模拟 Host</small><h1>完整的 WSL 工作界面</h1><p>它保留自己的侧栏、会话和外观。</p><div class="file"><small>README.md · 模拟文件预览</small><p><code>文件从所属的 WSL Host 读取。</code></p></div></main>';
  };
  element.stop = () => {};
  setTimeout(() => element.dispatchEvent(new Event('dom-ready')), 0);
  element.addEventListener('load', () => { if (element.srcdoc) element.dispatchEvent(new Event('dom-ready')); });
  return element;
};
const bridge = { acquire: async () => ({ lease: 'preview-lease', partition: 'preview' }), release: async () => {}, onOpenRequested: () => () => {} };
createRoot(document.getElementById('plugin')).render(<HostSwitcher model={model} bridge={bridge} />);
await model.refresh();
window.switcherPreview = model;
