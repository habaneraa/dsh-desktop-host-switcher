import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import styles from './client.css';
import { createClientModel } from './client-model.mjs';
import { mountDesktopView } from './desktop-view.mjs';
import { LOCALE, dictionaries, translate } from './locale.mjs';

const PANEL = 'dsh-desktop-host-switcher';
export const name = PANEL + '-client';
export const inject = ['connection', 'slots', 'locale'];

function MonitorIcon({ linux = false }) {
  return <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 4h18v13H3zM8 21h8m-4-4v4" />{linux && <path d="m7 8 3 3-3 3m6 0h4" />}
  </svg>;
}

function HostButton({ remote, buttonRef, expanded, onClick, t }) {
  return <button className="dsh-host-switcher-trigger" ref={buttonRef}
    aria-label={t('switchHost') + ': ' + t(remote ? 'wsl' : 'local')} title={t(remote ? 'wsl' : 'local')}
    aria-haspopup="dialog" aria-expanded={expanded} onClick={onClick}>
    <MonitorIcon linux={remote} />
    <span>{t(remote ? 'wsl' : 'local')}</span>
  </button>;
}

function GuestView({ model, entry, bridge, t }) {
  const ref = useRef(null);
  useEffect(() => {
    const view = mountDesktopView({ host: ref.current, entry, bridge, label: t('webview'),
      getLaunch: () => model.open(entry),
      onReady: () => model.viewReady(entry), onError: error => model.viewError(entry, new Error(t(error.message))),
      openExternal: url => window.open(url, '_blank', 'noopener') });
    return () => view.dispose();
  }, [model, entry, bridge]);
  return <div className="dsh-host-switcher-guest" ref={ref} />;
}

export function HostSwitcher({ model, bridge, t = translate() }) {
  const [, render] = useState(0), [expanded, setExpanded] = useState(false), [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(null), [distros, setDistros] = useState([]), [settingsError, setSettingsError] = useState(null), [saving, setSaving] = useState(false);
  const [menuStyle, setMenuStyle] = useState({});
  const [installation, setInstallation] = useState(null);
  const root = useRef(null), trigger = useRef(null), menu = useRef(null), wasRemote = useRef(false);
  const state = model.state, remote = model.selected === 'wsl';
  useEffect(() => model.subscribe(() => render(value => value + 1)), [model]);
  useEffect(() => {
    if (!expanded) return;
    const outside = event => { if (!menu.current?.contains(event.target) && !trigger.current?.contains(event.target)) setExpanded(false); };
    const escape = event => { if (event.key === 'Escape') { setExpanded(false); trigger.current?.focus(); } };
    document.addEventListener('pointerdown', outside); document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [expanded]);
  useEffect(() => {
    if (!expanded || !editing || !draft) return;
    let cancelled = false;
    setInstallation({ phase: 'checking' });
    const launchSettings = { distro: draft.distro, user: draft.user, command: draft.command || 'dsh' };
    const settingsKey = JSON.stringify(launchSettings);
    const timer = setTimeout(() => {
      void model.installation(launchSettings).then(result => {
        if (!cancelled) setInstallation({ phase: result.installed ? 'installed' : 'missing', version: result.version, settingsKey });
      }, error => { if (!cancelled) setInstallation({ phase: 'error', error: error.message, settingsKey }); });
    }, 400);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [model, expanded, editing, draft?.distro, draft?.user, draft?.command]);
  useLayoutEffect(() => {
    const element = root.current;
    element.showPopover();
    return () => element.hidePopover();
  }, []);
  useLayoutEffect(() => {
    if (remote || wasRemote.current) trigger.current?.focus();
    wasRemote.current = remote;
  }, [remote]);
  useLayoutEffect(() => {
    if (!expanded) return;
    const position = () => {
      const rect = trigger.current.getBoundingClientRect();
      const left = Math.max(12, Math.min(rect.left, window.innerWidth - 332));
      setMenuStyle({ left, top: rect.bottom + 8, maxHeight: Math.max(0, window.innerHeight - rect.bottom - 20) });
    };
    position(); window.addEventListener('resize', position);
    return () => window.removeEventListener('resize', position);
  }, [expanded]);
  const configurable = state && ['idle', 'error'].includes(state.phase) && !model.busy;
  const currentSettingsKey = draft && JSON.stringify({ distro: draft.distro, user: draft.user, command: draft.command || 'dsh' });
  const canUseWslAsDefault = state?.supported && installation?.settingsKey === currentSettingsKey &&
    installation.phase === 'installed' && typeof installation.version === 'string' && installation.version.length > 0;
  const chooseWsl = () => { setExpanded(false); void model.wsl(); };
  const toggleMenu = () => { setExpanded(value => !value); void model.refresh().catch(() => {}); };
  const settings = async () => {
    if (editing) { setEditing(false); return; }
    setEditing(true); setSettingsError(null); setDraft({ ...state.settings, command: state.settings.command || 'dsh' });
    try { setDistros(await model.distros()); }
    catch (error) { setSettingsError(error.message); }
  };
  const save = async event => {
    event.preventDefault(); setSaving(true); setSettingsError(null);
    try { await model.configure({ ...draft, command: draft.command || 'dsh' }); setEditing(false); }
    catch (error) { setSettingsError(error.message); }
    finally { setSaving(false); }
  };
  return <div className="dsh-host-switcher">
    <style>{styles}</style>
    <div className="dsh-host-switcher-layer" ref={root} popover="manual" role={remote ? 'dialog' : undefined}
      aria-modal={remote || undefined} aria-label={remote ? t('surface') : undefined}>
      {remote && <span className="dsh-host-switcher-focus-guard" tabIndex={0} onFocus={() => trigger.current?.focus()} />}
      <div className="dsh-host-switcher-dock">
        <HostButton remote={remote} buttonRef={trigger} expanded={expanded} onClick={toggleMenu} t={t} />
      </div>
      {expanded && <div className="dsh-host-switcher-menu" style={menuStyle} ref={menu} role="dialog" aria-label={t('switchHost')}>
        <div className="dsh-host-switcher-heading"><strong>{t('environment')}</strong><span>Host</span></div>
        <div className="dsh-host-switcher-choices">
          <button className="dsh-host-switcher-choice" aria-pressed={!remote} onClick={() => { model.local(); setExpanded(false); }}>
            <MonitorIcon /><span><strong>{t('local')}</strong><small>{t('localDescription')}</small></span><span aria-hidden="true">{!remote ? '✓' : ''}</span>
          </button>
          <button className="dsh-host-switcher-choice" aria-pressed={remote} onClick={chooseWsl} disabled={!state?.supported || model.operation === 'stop'}>
            <MonitorIcon linux /><span><strong>{t('wsl')}</strong><small className="dsh-host-switcher-status"><span className="dsh-host-switcher-dot" data-state={state?.phase || 'idle'} aria-hidden="true" />{state?.settings.distro || t('defaultDistro')} · {t(state?.phase ? 'status.' + state.phase : 'checking')}</small></span><span aria-hidden="true">{remote ? '✓' : ''}</span>
          </button>
        </div>
        {model.error && <p className="dsh-host-switcher-error" role="alert">{model.error}</p>}
        <div className="dsh-host-switcher-menu-actions">
          <button onClick={() => void settings()} disabled={!editing && !configurable}>{t('settings')}</button>
          {['starting', 'running', 'stopping'].includes(state?.phase) && <button onClick={() => void model.stop()} disabled={model.operation === 'stop'}>{t('stop')}</button>}
        </div>
        {editing && draft && <form className="dsh-host-switcher-settings" onSubmit={save}>
          <div className="dsh-host-switcher-default-row">
            <span>{t('defaultHost')}</span>
            <button className="dsh-host-switcher-switch" type="button" role="switch" aria-label={t('defaultHost')}
              aria-checked={draft.defaultHost === true} disabled={(!canUseWslAsDefault && !draft.defaultHost) || saving || !configurable}
              onClick={() => setDraft({ ...draft, defaultHost: !draft.defaultHost })}>
              <span />
            </button>
          </div>
          <label>{t('distro')}<select name="distro" value={draft.distro} onChange={event => setDraft({ ...draft, distro: event.target.value })} disabled={saving || !configurable}>
            <option value="">{t('defaultDistro')}</option>
            {[...new Set([...distros, ...(draft.distro ? [draft.distro] : [])])].map(distro => <option key={distro}>{distro}</option>)}
          </select></label>
          <label>{t('user')}<input name="user" value={draft.user} placeholder={t('defaultUser')} onChange={event => setDraft({ ...draft, user: event.target.value })} disabled={saving || !configurable} /></label>
          <label>{t('command')}<input name="command" value={draft.command} onChange={event => setDraft({ ...draft, command: event.target.value })} onBlur={() => { if (!draft.command) setDraft({ ...draft, command: 'dsh' }); }} disabled={saving || !configurable} /></label>
          <p className="dsh-host-switcher-installation" role="status" title={installation?.error}>
            <span>{t('installation')}</span><span>{installation?.phase === 'installed' ? installation.version : t('installation.' + (installation?.phase || 'checking'))}</span>
          </p>
          <p>{t('settingsHelp')}</p>
          {settingsError && <p className="dsh-host-switcher-error" role="alert">{settingsError}</p>}
          <button className="dsh-host-switcher-primary" type="submit" disabled={saving || !configurable}>{t(saving ? 'saving' : 'save')}</button>
        </form>}
      </div>}
      {(remote || model.entry) && <section className="dsh-host-switcher-surface" aria-label={t('surface')} aria-hidden={!remote} inert={!remote ? '' : undefined}
        style={{ visibility: remote ? 'visible' : 'hidden', pointerEvents: remote ? 'auto' : 'none' }}>
        <div className="dsh-host-switcher-body">
          {model.entry && <GuestView model={model} entry={model.entry} bridge={bridge} t={t} />}
          {model.viewPhase !== 'ready' && <div className="dsh-host-switcher-placeholder" role="status">
            <div className="dsh-host-switcher-placeholder-icon"><MonitorIcon linux /></div>
            <strong>{t(model.error ? 'unavailable' : model.viewPhase === 'loading' ? 'loading' : 'starting')}</strong>
            <p>{model.error || t('loadingHint')}</p>
            <div><button onClick={() => model.local()}>{t('back')}</button>
              {model.error && !model.busy && <button className="dsh-host-switcher-primary" onClick={chooseWsl}>{t(state?.phase === 'running' ? 'reconnect' : 'retry')}</button>}
              {state?.phase === 'starting' && <button onClick={() => void model.stop()}>{t('cancel')}</button>}</div>
          </div>}
        </div>
      </section>}
      {remote && <span className="dsh-host-switcher-focus-guard" tabIndex={0} onFocus={() => trigger.current?.focus()} />}
    </div>
  </div>;
}

export function apply(ctx) {
  const bridge = window.dshDesktop?.browser;
  if (location.origin !== 'dsh-app://app' || !document.documentElement.hasAttribute('data-windows-titlebar') || !bridge?.acquire || !bridge?.release) return;
  const api = async (endpoint, payload = {}) => {
    const result = await ctx.connection.rpc.call('/api', `${PANEL}/${endpoint}`, payload);
    if (!result.ok) throw new Error(result.error?.message || ctx.locale.bind(LOCALE)('requestFailed'));
    return result.value;
  };
  const model = createClientModel(api);
  ctx.effect(() => ctx.locale.register(LOCALE, dictionaries));
  ctx.slots.inject('shell.overlay', () => ctx.slots.register({ name: 'shell.overlay', id: PANEL, order: 100, locale: LOCALE }, props => <HostSwitcher model={model} bridge={bridge} t={props.t} />));
  ctx.effect(() => ctx.on('connection/reset', () => { void model.refresh().catch(() => {}); }));
  ctx.effect(() => () => model.dispose());
  void model.refresh().catch(error => { model.error = error.message; model.emit(); });
}
