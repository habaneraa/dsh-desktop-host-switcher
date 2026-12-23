import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import styles from './client.css';
import { createClientModel } from './client-model.mjs';
import { mountDesktopView } from './desktop-view.mjs';
import { LOCALE, dictionaries, translate } from './locale.mjs';

const PANEL = 'dsh-desktop-host-switcher';
const targetKey = settings => JSON.stringify([settings.distro, settings.user, settings.command || 'dsh']);
export const name = '@habaneraa/' + PANEL + '-client';
export const inject = ['connection', 'slots', 'locale'];

function MonitorIcon({ linux = false }) {
  return <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 4h18v13H3zM8 21h8m-4-4v4" />{linux && <path d="m7 8 3 3-3 3m6 0h4" />}
  </svg>;
}

function SmallIcon({ name }) {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {name === 'check' ? <path d="m5 12 4 4L19 6" /> : name === 'chevron' ? <path d="m9 5 7 7-7 7" /> : name === 'stop' ? <rect x="6" y="6" width="12" height="12" rx="2" /> : name === 'settings' ? <><path d="M4 7h16M4 17h16" /><path d="M8 4v6m8 4v6" /></> : <><circle cx="12" cy="12" r="9" /><path d="M12 11v6m0-10h.01" /></>}
  </svg>;
}

function HelpTip({ id, label, children }) {
  return <span className="dsh-host-switcher-help">
    <button type="button" aria-label={label} aria-describedby={id}><SmallIcon name="info" /></button>
    <span id={id} role="tooltip">{children}</span>
  </span>;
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
  const [notice, setNotice] = useState(null);
  const root = useRef(null), trigger = useRef(null), menu = useRef(null), settingsToggle = useRef(null), transition = useRef(null), wasRemote = useRef(false);
  const state = model.state, remote = model.selected === 'wsl';
  useEffect(() => model.subscribe(() => render(value => value + 1)), [model]);
  useEffect(() => {
    if (!expanded) return;
    const outside = event => { if (!menu.current?.contains(event.target) && !trigger.current?.contains(event.target)) setExpanded(false); };
    const escape = event => { if (event.key === 'Escape') { setExpanded(false); trigger.current?.focus(); } };
    const blur = () => setExpanded(false);
    document.addEventListener('pointerdown', outside); document.addEventListener('keydown', escape); window.addEventListener('blur', blur);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); window.removeEventListener('blur', blur); };
  }, [expanded]);
  useLayoutEffect(() => {
    if (!expanded) return;
    const element = menu.current;
    // React 18 不为 div popover 可靠注册原生 toggle 监听。
    const toggle = event => { if (event.newState === 'closed') setExpanded(false); };
    element.addEventListener('toggle', toggle);
    element.showPopover();
    return () => element.removeEventListener('toggle', toggle);
  }, [expanded]);
  useEffect(() => {
    if (!expanded || !editing || !draft) return;
    let cancelled = false;
    setInstallation({ phase: 'checking' });
    const launchSettings = { distro: draft.distro, user: draft.user, command: draft.command || 'dsh' };
    const settingsKey = targetKey(launchSettings);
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
    if (remote === wasRemote.current) return;
    wasRemote.current = remote;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const animation = transition.current.animate([
      { backdropFilter: 'blur(16px)', opacity: 1 },
      { backdropFilter: 'blur(0px)', opacity: 0 },
    ], { duration: 300, easing: 'ease-out' });
    return () => animation.cancel();
  }, [remote]);
  useLayoutEffect(() => {
    if (notice && !saving) settingsToggle.current?.focus();
  }, [notice, saving]);
  useLayoutEffect(() => {
    if (!expanded) return;
    const position = () => {
      const rect = trigger.current.getBoundingClientRect();
      setMenuStyle({ top: rect.bottom + 8, maxHeight: Math.max(0, window.innerHeight - rect.bottom - 20) });
    };
    position(); window.addEventListener('resize', position);
    return () => window.removeEventListener('resize', position);
  }, [expanded]);
  const active = ['starting', 'running', 'stopping'].includes(state?.phase);
  const pendingTarget = state?.activeSettings && targetKey(state.settings) !== targetKey(state.activeSettings);
  const currentSettingsKey = draft && targetKey(draft);
  const canUseWslAsDefault = state?.supported && installation?.settingsKey === currentSettingsKey &&
    installation.phase === 'installed' && typeof installation.version === 'string' && installation.version.length > 0;
  const saveDisabled = saving || (draft?.defaultHost && !canUseWslAsDefault);
  const chooseWsl = () => { setExpanded(false); void model.wsl(); };
  const toggleMenu = () => { setExpanded(value => !value); void model.refresh().catch(() => {}); };
  const settings = async () => {
    if (editing) { setEditing(false); return; }
    setEditing(true); setSettingsError(null); setNotice(null);
    if (!draft) setDraft({ ...state.settings, command: state.settings.command || 'dsh' });
    try { setDistros(await model.distros()); }
    catch (error) { setSettingsError(error.message); }
  };
  const save = async event => {
    event.preventDefault();
    if (saveDisabled) return;
    setSaving(true); setSettingsError(null);
    try {
      await model.configure({ ...draft, command: draft.command || 'dsh' });
      setEditing(false); setDraft(null); setNotice('saved');
    }
    catch (error) { setSettingsError(error.message); }
    finally { setSaving(false); }
  };
  return <div className="dsh-host-switcher" data-host={model.selected}>
    <style>{styles}</style>
    <div className="dsh-host-switcher-layer" ref={root} popover="manual" role={remote ? 'dialog' : undefined}
      aria-modal={remote || undefined} aria-label={remote ? t('surface') : undefined}>
      {remote && <span className="dsh-host-switcher-focus-guard" tabIndex={0} onFocus={() => trigger.current?.focus()} />}
      <div className="dsh-host-switcher-dock">
        <HostButton remote={remote} buttonRef={trigger} expanded={expanded} onClick={toggleMenu} t={t} />
      </div>
      {expanded && <div className="dsh-host-switcher-menu" style={menuStyle} ref={menu} popover="auto"
        role="dialog" aria-label={t('switchHost')}>
        <div className="dsh-host-switcher-environments">
          <div className="dsh-host-switcher-heading"><strong>{t('environment')}</strong>
            <HelpTip id={PANEL + '-environment-help'} label={t('environmentInfo')}>{t('environmentHelp')}</HelpTip>
          </div>
          <div className="dsh-host-switcher-choices">
            <button className="dsh-host-switcher-choice" aria-pressed={!remote} onClick={() => { model.local(); setExpanded(false); }}>
              <MonitorIcon /><strong>{t('local')}</strong>
              {!remote && <span className="dsh-host-switcher-selected"><SmallIcon name="check" /></span>}
            </button>
            <button className="dsh-host-switcher-choice" aria-pressed={remote} onClick={chooseWsl} disabled={!state?.supported || model.operation === 'stop' || saving}>
              <MonitorIcon linux /><strong>{t('wsl')}</strong>
              {remote && <span className="dsh-host-switcher-selected"><SmallIcon name="check" /></span>}
            </button>
          </div>
          {model.error && <p className="dsh-host-switcher-error" role="alert">{model.error}</p>}
        </div>
        <div className="dsh-host-switcher-runtime">
          <span className="dsh-host-switcher-status" role="status"><span className="dsh-host-switcher-dot" data-state={state?.phase || 'idle'} aria-hidden="true" /><span>WSL Host</span><span>{t(state?.phase ? 'status.' + state.phase : 'checking')}</span></span>
          {active && <button className="dsh-host-switcher-stop" aria-label={t('stop')} title={t('stopHelp')} onClick={() => void model.stop()} disabled={model.operation === 'stop'}><SmallIcon name="stop" />{t('stopShort')}</button>}
        </div>
        <section className="dsh-host-switcher-preferences" aria-label={t('settings')}>
          <div className="dsh-host-switcher-settings-heading">
            <button className="dsh-host-switcher-settings-toggle" ref={settingsToggle} aria-expanded={editing} aria-controls={PANEL + '-settings'} onClick={() => void settings()} disabled={!state?.supported || saving}>
              <SmallIcon name="settings" /><strong>{t('settings')}</strong><SmallIcon name="chevron" />
            </button>
            <HelpTip id={PANEL + '-settings-help'} label={t('settingsInfo')}>
              <span>{t('settingsHelp')}</span>
              <span>{t('settingsNextStart')}</span>
            </HelpTip>
          </div>
          {!editing && (notice || pendingTarget) && <p className="dsh-host-switcher-saved" role="status"><SmallIcon name="check" />{t(notice || 'settingsUpdated')}</p>}
        {editing && draft && <form id={PANEL + '-settings'} className="dsh-host-switcher-settings" onSubmit={save}>
          <div className="dsh-host-switcher-default-row">
            <span>{t('defaultHost')}<HelpTip id={PANEL + '-default-help'} label={t('defaultHostInfo')}>{t(canUseWslAsDefault ? 'defaultHostHelp' : 'defaultHostUnavailable')}</HelpTip></span>
            <button className="dsh-host-switcher-switch" type="button" role="switch" aria-label={t('defaultHost')}
              aria-checked={draft.defaultHost === true} disabled={(!canUseWslAsDefault && !draft.defaultHost) || saving}
              onClick={() => setDraft({ ...draft, defaultHost: !draft.defaultHost })}>
              <span />
            </button>
          </div>
          <label>{t('distro')}<select name="distro" value={draft.distro} onChange={event => setDraft({ ...draft, distro: event.target.value })} disabled={saving}>
            <option value="">{t('defaultDistro')}</option>
            {[...new Set([...distros, ...(draft.distro ? [draft.distro] : [])])].map(distro => <option key={distro}>{distro}</option>)}
          </select></label>
          <label>{t('user')}<input name="user" value={draft.user} placeholder={t('defaultUser')} onChange={event => setDraft({ ...draft, user: event.target.value })} disabled={saving} /></label>
          <label>{t('command')}<input name="command" value={draft.command} onChange={event => setDraft({ ...draft, command: event.target.value })} onBlur={() => { if (!draft.command) setDraft({ ...draft, command: 'dsh' }); }} disabled={saving} spellCheck={false} /></label>
          <p className="dsh-host-switcher-installation" data-phase={installation?.phase || 'checking'} role="status" aria-label={t('installation')} title={installation?.error}>
            <SmallIcon name={installation?.phase === 'installed' ? 'check' : 'info'} />
            <span>{installation?.phase === 'installed' ? 'DSH ' + installation.version : t('installation.' + (installation?.phase || 'checking'))}</span>
          </p>
          {settingsError && <p className="dsh-host-switcher-error" role="alert">{settingsError}</p>}
          <div className="dsh-host-switcher-settings-actions">
            <button type="button" disabled={saving} onClick={() => { setEditing(false); setDraft(null); setSettingsError(null); settingsToggle.current?.focus(); }}>{t('discard')}</button>
            <button className="dsh-host-switcher-primary" type="submit" disabled={saveDisabled}>{t(saving ? 'saving' : 'save')}</button>
          </div>
        </form>}
        </section>
      </div>}
      {(remote || model.entry) && <section className="dsh-host-switcher-surface" aria-label={t('surface')} aria-hidden={!remote} inert={!remote}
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
      <div className="dsh-host-switcher-transition" ref={transition} aria-hidden="true" />
      {remote && <span className="dsh-host-switcher-focus-guard" tabIndex={0} onFocus={() => trigger.current?.focus()} />}
    </div>
  </div>;
}

export function apply(ctx) {
  const bridge = window.dshDesktop?.browser;
  const root = document.documentElement;
  if (location.origin !== 'dsh-app://app' || root.dataset.platform !== 'win32' ||
      !root.hasAttribute('data-windows-titlebar') || !bridge?.acquire || !bridge?.release) return;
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
