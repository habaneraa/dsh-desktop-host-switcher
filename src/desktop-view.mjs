import { launchUrl, redact } from './urls.mjs';

// Uses only the official lease API. The guest runs unmodified DSH Web.
export function mountDesktopView({ host, entry, bridge, getLaunch, onReady, onError, openExternal, label,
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
      element.setAttribute('aria-label', label);
      element.setAttribute('src', 'about:blank#' + lease);
      element.addEventListener('dom-ready', () => {
        if (disposed) return;
        if (!initialized) {
          initialized = true;
          void element.loadURL(login).catch(() => report('view.loadFailed'));
          login = null;
        } else {
          try {
            if (new URL(element.getURL()).origin !== origin) { report('view.foreign'); adapter.dispose(); return; }
            clearTimeout(timer); onReady();
          } catch { report('view.invalid'); }
        }
      });
      element.addEventListener('will-navigate', event => {
        if (!initialized || disposed) return;
        try {
          const url = new URL(event.url);
          if (url.origin === origin) return;
          // Electron webview navigation events cannot be cancelled in the renderer.
          // Remove the owned guest rather than leaving a foreign page in its place.
          element.stop();
          if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) openExternal(url.href);
        } catch { element.stop(); }
        report('view.external');
        adapter.dispose();
      });
      const checkNavigation = event => {
        if (!initialized || disposed || event.isMainFrame === false) return;
        let local = false;
        try { local = new URL(event.url).origin === origin; } catch {}
        if (!local) {
          report('view.foreign'); adapter.dispose();
        }
      };
      element.addEventListener('did-redirect-navigation', checkNavigation);
      element.addEventListener('did-navigate', checkNavigation);
      element.addEventListener('did-fail-load', event => {
        if (event.isMainFrame && event.errorCode !== -3) report('view.loadFailed');
      });
      element.addEventListener('render-process-gone', () => report('view.exited'));
      unsubscribe = bridge.onOpenRequested?.(lease, value => {
        try {
          const url = new URL(value);
          if (!disposed && ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) openExternal(url.href);
        } catch {}
      });
      timer = setTimeout(() => report('view.timeout'), 45000);
      host.append(element);
    } catch { report('view.container'); adapter.dispose(); }
  })();
  return adapter;
}
