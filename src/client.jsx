import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import styles from './client.css';
import { createClientModel } from './client-model.mjs';
import { mountDesktopView } from './desktop-view.mjs';

const PANEL = 'dsh-desktop-host-switcher';
export const name = PANEL + '-client';
export const inject = ['connection', 'slots'];
const statusLabels = { idle: '未启动', starting: '正在启动', running: '运行中', stopping: '正在停止', error: '连接异常' };

function MonitorIcon({ linux = false }) {
  return <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 4h18v13H3zM8 21h8m-4-4v4" />{linux && <path d="m7 8 3 3-3 3m6 0h4" />}
  </svg>;
}

function GuestView({ model, entry, bridge }) {
  const ref = useRef(null);
  useEffect(() => {
    const view = mountDesktopView({ host: ref.current, entry, bridge,
      onReady: () => model.viewReady(entry), onError: error => model.viewError(entry, error),
      openExternal: url => window.open(url, '_blank', 'noopener') });
    return () => view.dispose();
  }, [model, entry, bridge]);
  return <div className="dsh-host-switcher-guest" ref={ref} />;
}

export function HostSwitcher({ model, bridge }) {
  const [, render] = useState(0), [expanded, setExpanded] = useState(false), [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(null), [distros, setDistros] = useState([]), [settingsError, setSettingsError] = useState(null), [saving, setSaving] = useState(false);
  const root = useRef(null), trigger = useRef(null), menu = useRef(null);
  useEffect(() => model.subscribe(() => render(value => value + 1)), [model]);
  useEffect(() => {
    if (!expanded) return;
    const outside = event => { if (!menu.current?.contains(event.target) && !trigger.current?.contains(event.target)) setExpanded(false); };
    const escape = event => { if (event.key === 'Escape') { setExpanded(false); trigger.current?.focus(); } };
    document.addEventListener('pointerdown', outside); document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [expanded]);
  // Official layout marker only; preserve and restore every existing inert value.
  useLayoutEffect(() => {
    if (model.selected !== 'wsl') return;
    const overlay = root.current?.closest('[data-shell-overlay]');
    const previousZ = overlay?.style.getPropertyValue('z-index');
    const previousPriority = overlay?.style.getPropertyPriority('z-index');
    overlay?.style.setProperty('z-index', '100');
    const siblings = [...(overlay?.parentElement.children || [])].filter(element => element !== overlay);
    const previous = siblings.map(element => [element, element.hasAttribute('inert')]);
    for (const [element] of previous) element.setAttribute('inert', '');
    trigger.current?.focus();
    return () => {
      for (const [element, inert] of previous) if (!inert) element.removeAttribute('inert');
      if (previousZ) overlay.style.setProperty('z-index', previousZ, previousPriority);
      else overlay?.style.removeProperty('z-index');
    };
  }, [model.selected]);
  const state = model.state, remote = model.selected === 'wsl';
  const configurable = state && ['idle', 'error'].includes(state.phase) && !model.busy;
  const chooseWsl = () => { setExpanded(false); void model.wsl(); };
  const settings = async () => {
    setEditing(value => !value); setSettingsError(null); setDraft({ ...state.settings });
    try { setDistros(await model.distros()); }
    catch (error) { setSettingsError(error.message); }
  };
  const save = async event => {
    event.preventDefault(); setSaving(true); setSettingsError(null);
    try { await model.configure(draft); setEditing(false); }
    catch (error) { setSettingsError(error.message); }
    finally { setSaving(false); }
  };
  return <div className="dsh-host-switcher" ref={root}>
    <div className="dsh-host-switcher-dock" data-remote={remote || undefined}>
      <button className="dsh-host-switcher-trigger" ref={trigger} aria-haspopup="dialog" aria-expanded={expanded}
        onClick={() => { setExpanded(value => !value); void model.refresh().catch(() => {}); }}>
        <MonitorIcon linux={remote} /><span>{remote ? 'WSL' : '本机'}</span>
        <span className="dsh-host-switcher-dot" data-state={state?.phase || 'idle'} />
        <span aria-hidden="true">⌄</span>
      </button>
      {expanded && <div className="dsh-host-switcher-menu" ref={menu} role="dialog" aria-label="切换 Host">
        <div className="dsh-host-switcher-heading"><strong>运行环境</strong><span>Host</span></div>
        <button className="dsh-host-switcher-choice" aria-pressed={!remote} onClick={() => { model.local(); setExpanded(false); }}>
          <MonitorIcon /><span><strong>本机</strong><small>Desktop 自带 Host</small></span><span aria-hidden="true">{!remote ? '✓' : ''}</span>
        </button>
        <button className="dsh-host-switcher-choice" aria-pressed={remote} onClick={chooseWsl} disabled={!state?.supported || model.operation === 'stop'}>
          <MonitorIcon linux /><span><strong>WSL</strong><small>{state?.settings.distro || '默认发行版'} · {statusLabels[state?.phase] || '检查中'}</small></span><span aria-hidden="true">{remote ? '✓' : ''}</span>
        </button>
        {model.error && <p className="dsh-host-switcher-error" role="alert">{model.error}</p>}
        <div className="dsh-host-switcher-menu-actions">
          <button onClick={() => void settings()} disabled={!configurable}>启动设置</button>
          {['starting', 'running', 'stopping'].includes(state?.phase) && <button onClick={() => void model.stop()} disabled={model.operation === 'stop'}>停止 WSL Host</button>}
        </div>
        {editing && draft && <form className="dsh-host-switcher-settings" onSubmit={save}>
          <label>WSL 发行版<select name="distro" value={draft.distro} onChange={event => setDraft({ ...draft, distro: event.target.value })} disabled={saving || !configurable}>
            <option value="">默认发行版</option>
            {[...new Set([...distros, ...(draft.distro ? [draft.distro] : [])])].map(distro => <option key={distro}>{distro}</option>)}
          </select></label>
          <label>Linux 用户<input name="user" value={draft.user} placeholder="默认用户" onChange={event => setDraft({ ...draft, user: event.target.value })} disabled={saving || !configurable} /></label>
          <label>DSH 可执行文件<input name="command" value={draft.command} placeholder="dsh" onChange={event => setDraft({ ...draft, command: event.target.value })} disabled={saving || !configurable} /></label>
          <p>使用 WSL 中已安装的 DSH。修改目标前先停止 Host。</p>
          {settingsError && <p className="dsh-host-switcher-error" role="alert">{settingsError}</p>}
          <button className="dsh-host-switcher-primary" type="submit" disabled={saving || !configurable}>{saving ? '正在保存…' : '保存设置'}</button>
        </form>}
      </div>}
    </div>
    {(remote || model.entry) && <section className="dsh-host-switcher-surface" aria-label="WSL Host 界面" aria-hidden={!remote} inert={!remote ? '' : undefined}
      style={{ visibility: remote ? 'visible' : 'hidden', pointerEvents: remote ? 'auto' : 'none' }}>
      <header className="dsh-host-switcher-bar"><MonitorIcon linux /><span>WSL</span><small>{state?.settings.distro || '默认发行版'}</small></header>
      <div className="dsh-host-switcher-body">
        {model.entry && <GuestView model={model} entry={model.entry} bridge={bridge} />}
        {model.viewPhase !== 'ready' && <div className="dsh-host-switcher-placeholder" role="status">
          <div className="dsh-host-switcher-placeholder-icon"><MonitorIcon linux /></div>
          <strong>{model.error ? 'WSL 暂时不可用' : model.viewPhase === 'loading' ? '正在打开 WSL 界面' : '正在启动 WSL Host'}</strong>
          <p>{model.error || '使用 WSL 中现有的 DSH，连接就绪后自动打开。'}</p>
          <div><button onClick={() => model.local()}>返回本机</button>
            {model.error && !model.busy && <button className="dsh-host-switcher-primary" onClick={chooseWsl}>{state?.phase === 'running' ? '重新连接' : '重试'}</button>}
            {state?.phase === 'starting' && <button onClick={() => void model.stop()}>取消启动</button>}</div>
        </div>}
      </div>
    </section>}
  </div>;
}

export function apply(ctx) {
  const bridge = window.dshDesktop?.browser;
  if (location.origin !== 'dsh-app://app' || !bridge?.acquire || !bridge?.release) return;
  const api = async (endpoint, payload = {}) => {
    const result = await ctx.connection.rpc.call('/api', `${PANEL}/${endpoint}`, payload);
    if (!result.ok) throw new Error(result.error?.message || 'Host 请求失败。');
    return result.value;
  };
  const model = createClientModel(api);
  ctx.effect(() => {
    const element = document.createElement('style'); element.dataset.dshDesktopHostSwitcher = ''; element.textContent = styles; document.head.append(element);
    return () => element.remove();
  });
  ctx.slots.inject('shell.overlay', () => ctx.slots.register({ name: 'shell.overlay', id: PANEL, order: 100 }, () => <HostSwitcher model={model} bridge={bridge} />));
  ctx.effect(() => ctx.on('connection/reset', () => { void model.refresh().catch(() => {}); }));
  ctx.effect(() => () => model.dispose());
  void model.refresh().catch(error => { model.error = error.message; model.emit(); });
}
