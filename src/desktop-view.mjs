import { launchUrl, redact } from './urls.mjs';

// Uses only the official lease API. The guest runs unmodified DSH Web.
export function mountDesktopView({ host, entry, bridge, getLaunch, onReady, onError, openExternal,
  createElement = () => document.createElement('webview') }) {
  let disposed = false, lease, element, unsubscribe, initialized = false, timer;
  const report = message => { if (!disposed) { clearTimeout(timer); onError(new Error(redact(message))); } };
  const adapter = {
    dispose() {
      if (disposed) return;
      disposed = true; clearTimeout(timer); unsubscribe?.(); element?.remove();
      if (lease) void bridge.release(lease).catch(() => {});
    },
  };
  void (async () => {
    try {
      const launch = await getLaunch();
      if (disposed) return;
      if (launch.instanceId !== entry.instanceId) throw new Error('Host instance changed');
      let login = launchUrl(launch.url);
      const origin = new URL(login).origin;
      const reservation = await bridge.acquire('dsh-desktop-host-switcher:' + entry.instanceId);
      lease = reservation.lease;
      if (disposed) { await bridge.release(lease); return; }
      element = createElement();
      element.className = 'dsh-host-switcher-webview';
      element.setAttribute('name', lease);
      element.setAttribute('partition', reservation.partition);
      element.setAttribute('allowpopups', '');
      element.setAttribute('aria-label', 'WSL DSH Web');
      element.setAttribute('src', 'about:blank#' + lease);
      element.addEventListener('dom-ready', () => {
        if (disposed) return;
        if (!initialized) {
          initialized = true;
          void element.loadURL(login).catch(() => report('WSL 页面加载失败，请重新连接。'));
          login = null;
        } else {
          try {
            if (new URL(element.getURL()).origin !== origin) { report('WSL 页面已离开所属 Host，请重新连接。'); return; }
            clearTimeout(timer); onReady();
          } catch { report('WSL 页面地址无效。'); }
        }
      });
      element.addEventListener('will-navigate', event => {
        if (!initialized) return;
        try {
          const url = new URL(event.url);
          if (url.origin === origin) return;
          // Electron webview navigation events cannot be cancelled in the renderer.
          // Remove the owned guest rather than leaving a foreign page in its place.
          element.stop();
          if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) openExternal(url.href);
        } catch { element.stop(); }
        report('链接已交给外部浏览器，请重新连接 WSL 界面。');
        adapter.dispose();
      });
      element.addEventListener('did-navigate', event => {
        if (!initialized || disposed) return;
        let local = false;
        try { local = new URL(event.url).origin === origin; } catch {}
        if (!local) {
          report('WSL 页面已离开所属 Host，请重新连接。'); adapter.dispose();
        }
      });
      element.addEventListener('did-fail-load', event => {
        if (event.isMainFrame && event.errorCode !== -3) report('WSL 页面加载失败，请检查 Host 状态并重新连接。');
      });
      element.addEventListener('render-process-gone', () => report('WSL 页面已退出，可以重新连接；Host 由插件单独管理。'));
      unsubscribe = bridge.onOpenRequested?.(lease, value => {
        try {
          const url = new URL(value);
          if (!disposed && ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) openExternal(url.href);
        } catch {}
      });
      timer = setTimeout(() => report('WSL 页面连接超时，可以返回本机或重新连接。'), 45000);
      host.append(element);
    } catch { report('无法创建 Desktop 隔离容器，请确认 DSH Desktop 版本支持 browser.acquire。'); }
  })();
  return adapter;
}
