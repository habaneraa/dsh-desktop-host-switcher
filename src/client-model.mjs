import { redact } from './urls.mjs';

export function createClientModel(api, { setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  const listeners = new Set();
  let disposed = false, timer, refreshPromise, revision = 0, statusEpoch = 0, autoStartChecked = false;
  const model = {
    state: null, selected: 'local', entry: null, viewPhase: 'idle', error: null, busy: false, operation: null,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    emit() { if (!disposed) for (const listener of listeners) listener(); },
    async refresh() {
      if (refreshPromise) return refreshPromise;
      const epoch = statusEpoch;
      const operation = api('status').then(state => {
        if (disposed || epoch !== statusEpoch) return model.state || state;
        model.state = state;
        if (model.entry && state.instanceId !== model.entry.instanceId) {
          model.entry = null; model.viewPhase = 'idle';
          if (!model.busy && !state.error) model.selected = 'local';
        }
        if (state.phase === 'error' || state.error) model.error = state.error;
        model.emit(); schedule();
        if (!autoStartChecked) {
          autoStartChecked = true;
          if (state.supported && state.settings.defaultHost) void model.wsl();
        }
        return state;
      }).finally(() => { if (refreshPromise === operation) refreshPromise = null; });
      refreshPromise = operation;
      return operation;
    },
    local() { model.selected = 'local'; model.emit(); },
    async wsl() {
      if (model.operation === 'stop') return;
      if (model.busy) { model.selected = 'wsl'; model.emit(); return; }
      const current = ++revision;
      model.selected = 'wsl'; model.error = null;
      if (model.entry && model.viewPhase !== 'error') { model.emit(); return; }
      model.entry = null;
      model.busy = true; model.operation = 'start'; model.viewPhase = 'starting'; model.emit();
      try {
        const initial = model.state?.phase === 'running' ? model.state : await api('start');
        if (disposed || current !== revision) return;
        if (initial.phase === 'error') throw new Error(initial.error);
        invalidateStatus();
        let state = await model.refresh();
        while (!disposed && current === revision && state.phase === 'starting') {
          await new Promise(resolve => setTimeout(resolve, 350));
          if (disposed || current !== revision) return;
          state = await model.refresh();
        }
        if (disposed || current !== revision || model.selected !== 'wsl') return;
        if (state.phase !== 'running') throw new Error(state.error || 'WSL Host 尚未运行。');
        model.entry = { instanceId: state.instanceId }; model.viewPhase = 'loading';
      } catch (error) {
        if (!disposed && current === revision) { model.error = redact(error.message); model.viewPhase = 'error'; }
      } finally {
        if (current === revision) { model.busy = false; model.operation = null; }
        model.emit();
      }
    },
    async open(entry) {
      const result = await api('open');
      if (disposed || model.entry !== entry || result.instanceId !== entry.instanceId) throw new Error('WSL 页面已关闭或 Host 已更换。');
      return result;
    },
    viewReady(entry) { if (model.entry === entry) { model.viewPhase = 'ready'; model.error = null; model.emit(); } },
    viewError(entry, error) { if (model.entry === entry) { model.viewPhase = 'error'; model.error = redact(error.message); model.emit(); } },
    async stop() {
      invalidateStatus();
      revision++; model.busy = true; model.operation = 'stop'; model.entry = null; model.selected = 'local'; model.viewPhase = 'idle'; model.error = null; model.emit();
      try { await api('stop'); invalidateStatus(); await model.refresh(); }
      catch (error) { model.error = redact(error.message); }
      finally { model.busy = false; model.operation = null; model.emit(); schedule(); }
    },
    async configure(settings) {
      await api('configure', settings);
      // 保存与停止可以并发；操作响应里的快照可能已过时，重新读取权威状态。
      invalidateStatus();
      const state = await model.refresh();
      model.error = state.error || (model.viewPhase === 'error' ? model.error : null); model.emit(); schedule();
    },
    async distros() { return api('distros'); },
    async installation(settings) { return api('installation', settings); },
    dispose() { disposed = true; revision++; clearTimer(timer); listeners.clear(); },
  };
  // 操作后让旧状态请求失效，避免迟到的响应覆盖新实例或新设置。
  function invalidateStatus() { statusEpoch++; refreshPromise = null; clearTimer(timer); }
  function schedule() {
    clearTimer(timer);
    if (!disposed && ['starting', 'running', 'stopping'].includes(model.state?.phase)) {
      timer = setTimer(() => { void model.refresh().catch(error => { model.error = redact(error.message); model.emit(); schedule(); }); }, 2500);
    }
  }
  return model;
}
