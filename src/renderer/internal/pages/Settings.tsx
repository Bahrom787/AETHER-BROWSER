/**
 * Settings page. Every control writes through the validated settings store in the main
 * process, so changes apply to all windows and pages at once.
 */
import {
  Archive,
  Bot,
  Download,
  Gauge,
  Keyboard,
  Layers,
  Monitor,
  Palette,
  Puzzle,
  RotateCcw,
  Save,
  Search,
  Settings as SettingsIcon,
  Shield,
  Trash2,
  Upload,
  Wrench,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { AI_PROVIDER_KINDS, KEY_OPTIONAL, KEY_REQUIRED, modelLabel, newProviderConfig, type AiConnectionStatus, type AiDetectedServer } from '@shared/ai';
import { NetworkNote, StartServerSteps, StatusDot, statusText } from '@common/ai-status';
import { COMMANDS, acceleratorFromInput, formatAccelerator, type CommandId } from '@shared/commands';
import { UI_MODES, type FullscreenPreset } from '@shared/fullscreen';
import { effectiveKeybindings, type AiProviderConfig, type AiProviderKind } from '@shared/settings';
import { SPACE_TEMPLATES } from '@shared/spaces';
import { BUILT_IN_THEMES } from '@shared/themes';
import type { PermissionDecision, PermissionRecord, TabSet } from '@shared/types';
import { SEARCH_ENGINES } from '@shared/url';
import { call, on, platform } from '@common/api';
import { WORKSPACE_ICONS, NamedIcon } from '@common/Icon';
import { useCore } from '@common/store';
import { ColorInput, Field, Section, Select, Slider, Toggle } from '@common/ui';
import { PageHeader, errorText } from '../Shell';
import { AiModesSettings, ModelParameters } from './AiOptions';

const SECTIONS = [
  { id: 'general', title: 'General', icon: SettingsIcon },
  { id: 'modes', title: 'Interface modes', icon: Monitor },
  { id: 'workspaces', title: 'Workspaces & profiles', icon: Layers },
  { id: 'privacy', title: 'Privacy & security', icon: Shield },
  { id: 'downloads', title: 'Downloads', icon: Download },
  { id: 'ai', title: 'AI assistant', icon: Bot },
  { id: 'shortcuts', title: 'Keyboard shortcuts', icon: Keyboard },
  { id: 'developer', title: 'Developer', icon: Wrench },
  { id: 'backup', title: 'Import & reset', icon: Upload },
] as const;
type SectionId = (typeof SECTIONS)[number]['id'];

const COLORS = ['#7c9cff', '#a78bfa', '#f472b6', '#fb7185', '#fbbf24', '#4ade80', '#2dd4bf', '#38bdf8'];

function General() {
  const settings = useCore((s) => s.settings);
  const update = useCore((s) => s.updateSettings);
  if (!settings) return null;
  return (
    <>
      <Section title="On startup">
        <Field label="Restore tabs from last time">
          <Toggle checked={settings.startup.restoreSession} onChange={(v) => void update({ startup: { restoreSession: v } })} />
        </Field>
        <Field label="Home page" hint="Opened by the Home button and new windows.">
          <input className="ae-input !w-72" defaultValue={settings.startup.homepage} onBlur={(e) => void update({ startup: { homepage: e.target.value.trim() || 'aether://newtab/' } })} />
        </Field>
      </Section>
      <Section title="Search">
        <Field label="Search engine" hint="Used by the address bar and the new tab page.">
          <Select
            value={settings.search.engine}
            options={[...SEARCH_ENGINES.map((e) => ({ value: e.id, label: e.name })), { value: 'custom', label: 'Custom…' }]}
            onChange={(engine) => void update({ search: { engine } })}
          />
        </Field>
        {settings.search.engine === 'custom' ? (
          <Field label="Custom search address" hint="Use %s where the search words go, e.g. https://search.example/?q=%s">
            <input
              className="ae-input !w-80"
              defaultValue={settings.search.customTemplate ?? ''}
              onBlur={(e) => void update({ search: { customTemplate: e.target.value.includes('%s') ? e.target.value.trim() : null } })}
            />
          </Field>
        ) : null}
        <Field label="Show history and bookmark suggestions while typing">
          <Toggle checked={settings.search.suggestions} onChange={(v) => void update({ search: { suggestions: v } })} />
        </Field>
      </Section>
      <Section title="Appearance" description="Themes, colours, transparency, layout and more live in Aether Studio.">
        <div className="flex flex-wrap gap-2 py-2">
          {BUILT_IN_THEMES.slice(0, 6).map((t) => (
            <button
              key={t.id}
              className={`ae-btn ${settings.appearance.themeId === t.id ? 'primary' : 'subtle'}`}
              onClick={() => void update({ appearance: { themeId: t.id } })}
            >
              <span className="w-3 h-3 rounded-full" style={{ background: t.dark.accent }} /> {t.name}
            </button>
          ))}
          <a className="ae-btn subtle" href="aether://studio/">
            <Palette /> Open Aether Studio
          </a>
        </div>
      </Section>
      <Section title="Layout">
        <Field label="Show sidebar">
          <Toggle checked={settings.layout.sidebarVisible} onChange={(v) => void update({ layout: { sidebarVisible: v } })} />
        </Field>
        <Field label="Show bookmarks bar">
          <Toggle checked={settings.layout.bookmarksBarVisible} onChange={(v) => void update({ layout: { bookmarksBarVisible: v } })} />
        </Field>
        <Field label="Sidebar side">
          <Select
            value={settings.layout.sidebarSide}
            options={[
              { value: 'left', label: 'Left' },
              { value: 'right', label: 'Right' },
            ]}
            onChange={(v) => void update({ layout: { sidebarSide: v } })}
          />
        </Field>
      </Section>
      <Section title="More">
        <div className="flex flex-wrap gap-2 py-2">
          <a className="ae-btn subtle" href="aether://performance/">
            <Gauge /> Performance
          </a>
          <a className="ae-btn subtle" href="aether://extensions/">
            <Puzzle /> Extensions
          </a>
          <a className="ae-btn subtle" href="aether://about/">
            About Aether
          </a>
        </div>
      </Section>
    </>
  );
}

function PresetEditor({ preset, onChange, onDelete }: { preset: FullscreenPreset; onChange: (p: FullscreenPreset) => void; onDelete: () => void }) {
  const toggle = (key: 'showTabs' | 'showAddressBar' | 'showSidebar' | 'showBookmarksBar' | 'autoHide' | 'floating' | 'enterWindowFullscreen', label: string) => (
    <label className="flex items-center gap-2 text-[13px]">
      <input type="checkbox" checked={preset[key]} onChange={(e) => onChange({ ...preset, [key]: e.target.checked })} /> {label}
    </label>
  );
  return (
    <div className="rounded-[var(--ae-radius-sm)] bg-ae-raised p-4 mb-3">
      <div className="flex items-center gap-2 mb-3">
        <input className="ae-input !w-56 font-medium" value={preset.name} maxLength={64} onChange={(e) => onChange({ ...preset, name: e.target.value || 'Preset' })} />
        <button className="ae-btn subtle ml-auto" onClick={() => void call('ui:setMode', 'custom', preset.id)}>
          Use now
        </button>
        <button className="ae-icon-btn" aria-label="Delete preset" onClick={onDelete}>
          <Trash2 />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2 mb-3">
        {toggle('showTabs', 'Show tabs')}
        {toggle('showAddressBar', 'Show address bar')}
        {toggle('showSidebar', 'Show sidebar')}
        {toggle('showBookmarksBar', 'Show bookmarks bar')}
        {toggle('autoHide', 'Hide panels until revealed')}
        {toggle('floating', 'Floating panels')}
        {toggle('enterWindowFullscreen', 'Also enter window fullscreen')}
      </div>
      <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-[13px]">
        <label className="flex flex-col gap-1">
          Panel opacity
          <Slider value={preset.panelOpacity} min={0.3} max={1} step={0.05} onChange={(v) => onChange({ ...preset, panelOpacity: v })} format={(v) => `${Math.round(v * 100)}%`} />
        </label>
        <label className="flex flex-col gap-1">
          Reveal delay
          <Slider value={preset.revealDelay} min={0} max={1500} step={50} onChange={(v) => onChange({ ...preset, revealDelay: v })} format={(v) => `${v} ms`} />
        </label>
        <label className="flex flex-col gap-1">
          Edge sensitivity
          <Slider value={preset.sensitivity} min={1} max={40} onChange={(v) => onChange({ ...preset, sensitivity: v })} format={(v) => `${v} px`} />
        </label>
        <label className="flex flex-col gap-1">
          Animation
          <select className="ae-input" value={preset.animation} onChange={(e) => onChange({ ...preset, animation: e.target.value as FullscreenPreset['animation'] })}>
            <option value="slide">Slide</option>
            <option value="fade">Fade</option>
            <option value="scale">Scale</option>
            <option value="none">None</option>
          </select>
        </label>
        <div className="flex flex-col gap-1">
          Reveal from edges
          <div className="flex gap-3">
            {(['top', 'bottom', 'left', 'right'] as const).map((edge) => (
              <label key={edge} className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={preset.revealEdges.includes(edge)}
                  onChange={(e) => {
                    const edges = e.target.checked ? [...preset.revealEdges, edge] : preset.revealEdges.filter((x) => x !== edge);
                    if (edges.length) onChange({ ...preset, revealEdges: edges });
                  }}
                />
                {edge}
              </label>
            ))}
          </div>
        </div>
        <label className="flex flex-col gap-1">
          Hotkey
          <ShortcutRecorder value={preset.hotkey} onChange={(hotkey) => onChange({ ...preset, hotkey })} />
        </label>
      </div>
    </div>
  );
}

function Modes() {
  const settings = useCore((s) => s.settings);
  const update = useCore((s) => s.updateSettings);
  const replace = useCore((s) => s.replaceSection);
  if (!settings) return null;
  const fs = settings.fullscreen;
  const keys = effectiveKeybindings(settings, platform);
  const setPresets = (presets: FullscreenPreset[]) => void replace('fullscreen', { ...fs, presets });
  return (
    <>
      <Section
        title="Interface mode"
        description="Window fullscreen, a page’s own fullscreen (like a video) and the interface mode are separate. You can always get back with Esc pressed twice or the exit shortcut."
      >
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2 py-2">
          {UI_MODES.map((m) => (
            <button
              key={m.id}
              className={`text-left p-3 rounded-[var(--ae-radius-sm)] border ${fs.mode === m.id ? 'border-[var(--ae-accent)] bg-[var(--ae-accent-soft)]' : 'border-ae-border hover:bg-ae-raised'}`}
              onClick={() => void call('ui:setMode', m.id)}
            >
              <div className="text-sm font-medium flex items-center">
                {m.title}
                <span className="ml-auto ae-kbd">{formatAccelerator(keys[`mode.${m.id}` as CommandId], platform)}</span>
              </div>
              <div className="text-xs text-muted mt-1">{m.description}</div>
            </button>
          ))}
        </div>
        <Field label="Exit fullscreen and restore the interface" hint="Always works, in every mode.">
          <span className="ae-kbd">{formatAccelerator(keys['fullscreen.exit'], platform)}</span>
        </Field>
        <Field label="Reveal hidden panels">
          <span className="ae-kbd">{formatAccelerator(keys['ui.reveal'], platform)}</span>
        </Field>
        <Field label="Toggle window fullscreen">
          <span className="ae-kbd">{formatAccelerator(keys['fullscreen.window'], platform)}</span>
        </Field>
      </Section>
      <Section title="Behaviour">
        <Field label="Reveal delay" hint="How long the pointer rests at the screen edge before panels appear in Immersive mode.">
          <div className="w-56">
            <Slider value={fs.revealDelay} min={0} max={1500} step={50} onChange={(v) => void update({ fullscreen: { revealDelay: v } })} format={(v) => `${v} ms`} />
          </div>
        </Field>
        <Field label="Edge sensitivity">
          <div className="w-56">
            <Slider value={fs.sensitivity} min={1} max={40} onChange={(v) => void update({ fullscreen: { sensitivity: v } })} format={(v) => `${v} px`} />
          </div>
        </Field>
        <Field label="Panel opacity">
          <div className="w-56">
            <Slider value={fs.panelOpacity} min={0.3} max={1} step={0.05} onChange={(v) => void update({ fullscreen: { panelOpacity: v } })} format={(v) => `${Math.round(v * 100)}%`} />
          </div>
        </Field>
        <Field label="Animation">
          <Select
            value={fs.animation}
            options={[
              { value: 'slide', label: 'Slide' },
              { value: 'fade', label: 'Fade' },
              { value: 'scale', label: 'Scale' },
              { value: 'none', label: 'None' },
            ]}
            onChange={(v) => void update({ fullscreen: { animation: v } })}
          />
        </Field>
        <Field label="Remember the mode for each site">
          <Toggle checked={fs.rememberPerSite} onChange={(v) => void update({ fullscreen: { rememberPerSite: v } })} />
        </Field>
        <Field label="Restore the standard interface after leaving window fullscreen">
          <Toggle checked={fs.restoreOnExit} onChange={(v) => void update({ fullscreen: { restoreOnExit: v } })} />
        </Field>
        <Field label="Show a reminder of how to exit">
          <Toggle checked={fs.showExitHint} onChange={(v) => void update({ fullscreen: { showExitHint: v } })} />
        </Field>
      </Section>
      <Section
        title="Custom presets"
        actions={
          <button
            className="ae-btn subtle"
            onClick={() =>
              setPresets([
                ...fs.presets,
                { ...(fs.presets[0] as FullscreenPreset), id: `preset-${Math.random().toString(36).slice(2, 8)}`, name: 'New preset', hotkey: null },
              ])
            }
          >
            Add preset
          </button>
        }
      >
        {fs.presets.map((p) => (
          <PresetEditor
            key={p.id}
            preset={p}
            onChange={(next) => setPresets(fs.presets.map((x) => (x.id === p.id ? next : x)))}
            onDelete={() => fs.presets.length > 1 && setPresets(fs.presets.filter((x) => x.id !== p.id))}
          />
        ))}
      </Section>
      {Object.keys(fs.perSite).length ? (
        <Section title="Remembered sites">
          {Object.entries(fs.perSite).map(([host, mode]) => (
            <Field key={host} label={host}>
              <span className="text-xs text-muted">{mode}</span>
              <button
                className="ae-icon-btn"
                aria-label={`Forget ${host}`}
                onClick={() => {
                  const perSite = { ...fs.perSite };
                  delete perSite[host];
                  void replace('fullscreen', { ...fs, perSite });
                }}
              >
                <Trash2 />
              </button>
            </Field>
          ))}
        </Section>
      ) : null}
    </>
  );
}

function Workspaces() {
  const snapshot = useCore((s) => s.snapshot);
  const settings = useCore((s) => s.settings);
  const [newProfile, setNewProfile] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [setsVersion, setSetsVersion] = useState(0);
  if (!snapshot || !settings) return null;
  const themes = [...BUILT_IN_THEMES, ...settings.appearance.customThemes];
  const run = (p: Promise<unknown>) => p.catch((e) => setError(errorText(e)));
  return (
    <>
      {error ? <div className="mb-3 text-sm text-[var(--ae-danger)]">{error}</div> : null}
      <Section
        title="Workspaces"
        description="Each workspace keeps its own tabs, groups, colour, icon and, if you like, theme."
        actions={
          <div className="flex gap-2">
            <select
              className="ae-input !w-44"
              aria-label="Add from template"
              value=""
              onChange={(e) => {
                const t = SPACE_TEMPLATES.find((x) => x.id === e.target.value);
                if (t) void run(call('workspace:create', { name: t.name, icon: t.icon, color: t.color }));
              }}
            >
              <option value="">Add from template…</option>
              {SPACE_TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <button className="ae-btn subtle" onClick={() => void run(call('workspace:create', { name: `Workspace ${snapshot.workspaces.length + 1}`, icon: 'layers', color: COLORS[snapshot.workspaces.length % COLORS.length] }))}>
              Add workspace
            </button>
          </div>
        }
      >
        {[...snapshot.workspaces]
          .sort((a, b) => a.order - b.order)
          .map((w) => (
            <div key={w.id} className="flex flex-wrap items-center gap-3 py-3 border-b border-ae-border last:border-0">
              <span style={{ color: w.color }}>
                <NamedIcon name={w.icon} size={18} />
              </span>
              <input className="ae-input !w-44" defaultValue={w.name} maxLength={40} onBlur={(e) => e.target.value.trim() && void run(call('workspace:update', w.id, { name: e.target.value.trim() }))} />
              <select className="ae-input !w-32" value={w.icon} onChange={(e) => void run(call('workspace:update', w.id, { icon: e.target.value }))} aria-label="Icon">
                {Object.keys(WORKSPACE_ICONS).map((i) => (
                  <option key={i} value={i}>
                    {i}
                  </option>
                ))}
              </select>
              <ColorInput value={w.color} onChange={(color) => void run(call('workspace:update', w.id, { color }))} label="Workspace colour" />
              <select className="ae-input !w-40" value={w.themeId ?? ''} onChange={(e) => void run(call('workspace:update', w.id, { themeId: e.target.value || null }))} aria-label="Theme">
                <option value="">Global theme</option>
                {themes.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
              <select className="ae-input !w-36" value={w.profileId} onChange={(e) => void run(call('workspace:update', w.id, { profileId: e.target.value }))} aria-label="Profile">
                {snapshot.profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <span className="text-xs text-muted">{snapshot.tabs.filter((t) => t.workspaceId === w.id).length} tabs</span>
              <button className="ae-icon-btn ml-auto" title="Save these tabs as a set" aria-label={`Save tabs of ${w.name}`} onClick={() => void run(call('spaces:saveTabs', w.id).then(() => setSetsVersion((v) => v + 1)))}>
                <Save />
              </button>
              <button
                className="ae-icon-btn"
                title="Archive: keep the tabs as a set and close the workspace"
                aria-label={`Archive ${w.name}`}
                disabled={snapshot.workspaces.length <= 1}
                onClick={() => void run(call('spaces:archive', w.id).then(() => setSetsVersion((v) => v + 1)))}
              >
                <Archive />
              </button>
              <button className="ae-icon-btn" aria-label={`Delete ${w.name}`} disabled={snapshot.workspaces.length <= 1} onClick={() => void run(call('workspace:remove', w.id))}>
                <Trash2 />
              </button>
            </div>
          ))}
        <p className="text-xs text-muted mt-3">Changing a workspace’s profile applies to tabs opened afterwards. Tabs that are already open keep their session.</p>
      </Section>
      <SavedSets version={setsVersion} onError={setError} />
      <Section title="Profiles" description="Profiles keep cookies, logins, cache and site storage completely separate.">
        {snapshot.profiles.map((p) => (
          <div key={p.id} className="flex items-center gap-3 py-3 border-b border-ae-border last:border-0">
            <span className="w-3 h-3 rounded-full" style={{ background: p.color }} />
            <input className="ae-input !w-52" defaultValue={p.name} onBlur={(e) => e.target.value.trim() && void run(call('profile:rename', p.id, e.target.value.trim()))} />
            <button className="ae-btn subtle ml-auto" onClick={() => void run(call('profile:clearData', p.id, ['cookies', 'cache', 'storage']))}>
              Clear data
            </button>
            <button className="ae-icon-btn" aria-label={`Delete ${p.name}`} disabled={snapshot.profiles.length <= 1} onClick={() => void run(call('profile:remove', p.id))}>
              <Trash2 />
            </button>
          </div>
        ))}
        <div className="flex gap-2 pt-3">
          <input className="ae-input !w-52" placeholder="New profile name" value={newProfile} onChange={(e) => setNewProfile(e.target.value)} />
          <button
            className="ae-btn subtle"
            disabled={!newProfile.trim()}
            onClick={() => {
              void run(call('profile:create', newProfile.trim(), COLORS[snapshot.profiles.length % COLORS.length] as string));
              setNewProfile('');
            }}
          >
            Add profile
          </button>
        </div>
      </Section>
    </>
  );
}

/** Saved and archived tab sets: search, open again, rename, delete, export and import. */
function SavedSets({ version, onError }: { version: number; onError: (e: string) => void }) {
  const snapshot = useCore((s) => s.snapshot);
  const [query, setQuery] = useState('');
  const [sets, setSets] = useState<TabSet[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [reloads, setReloads] = useState(0);
  useEffect(() => {
    void call('spaces:list', query).then(setSets);
  }, [query, version, reloads]);
  const reload = () => setReloads((n) => n + 1);
  const run = (p: Promise<unknown>) => p.then(reload).catch((e) => onError(errorText(e)));
  const profileName = (id: string) => snapshot?.profiles.find((p) => p.id === id)?.name ?? 'Default (profile was deleted)';
  const importFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const n = await call('spaces:import', await file.text());
      setStatus(n === 1 ? 'Imported 1 space as a saved set.' : `Imported ${n} spaces as saved sets.`);
      reload();
    } catch (e) {
      onError(errorText(e));
    }
  };
  return (
    <Section
      title="Saved and archived tabs"
      description="A saved set keeps the addresses, titles and pins of a workspace’s tabs. Cookies and logins stay in the profile, and a set opens again in the profile it came from."
      actions={
        <div className="flex gap-2">
          <button className="ae-btn subtle" onClick={() => void call('spaces:exportToFile').then((ok) => ok && setStatus('Spaces exported.')).catch((e) => onError(errorText(e)))}>
            <Download size={14} /> Export
          </button>
          <label className="ae-btn subtle cursor-pointer">
            <Upload size={14} /> Import
            <input type="file" accept="application/json,.json" className="hidden" data-testid="spaces-import" onChange={(e) => void importFile(e.target.files?.[0]).finally(() => (e.target.value = ''))} />
          </label>
        </div>
      }
    >
      {status ? (
        <div role="status" className="mb-2 text-sm text-muted">
          {status}
        </div>
      ) : null}
      <input className="ae-input mb-2" type="search" placeholder="Search saved sets by name, page title or address" aria-label="Search saved sets" value={query} onChange={(e) => setQuery(e.target.value)} />
      {sets.length === 0 ? (
        <p className="text-sm text-muted py-2">{query ? 'No saved sets match.' : 'Nothing saved yet. Use the save or archive button on a workspace.'}</p>
      ) : (
        sets.map((set) => (
          <div key={set.id} data-testid="saved-set" className="flex flex-wrap items-center gap-3 py-2 border-b border-ae-border last:border-0">
            <span style={{ color: set.color }}>
              <NamedIcon name={set.icon} size={16} />
            </span>
            <input className="ae-input !w-44" defaultValue={set.name} maxLength={60} aria-label="Set name" onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== set.name && void run(call('spaces:rename', set.id, e.target.value.trim()))} />
            <span className="text-xs text-muted">
              {set.tabs.length} {set.tabs.length === 1 ? 'tab' : 'tabs'} · {profileName(set.profileId)} · {new Date(set.createdAt).toLocaleDateString()}
              {set.archived ? ' · archived' : ''}
            </span>
            <button className="ae-btn subtle ml-auto" onClick={() => void run(call('spaces:restore', set.id))}>
              Open as workspace
            </button>
            <button className="ae-icon-btn" aria-label={`Delete saved set ${set.name}`} onClick={() => void run(call('spaces:delete', set.id))}>
              <Trash2 />
            </button>
          </div>
        ))
      )}
    </Section>
  );
}

function Privacy() {
  const settings = useCore((s) => s.settings);
  const snapshot = useCore((s) => s.snapshot);
  const update = useCore((s) => s.updateSettings);
  const [perms, setPerms] = useState<PermissionRecord[]>([]);
  const [profileId, setProfileId] = useState<string>('');
  const [cookies, setCookies] = useState<number | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const reload = () => void call('permissions:list').then(setPerms);
  useEffect(reload, []);
  useEffect(() => {
    if (!profileId && snapshot?.profiles[0]) setProfileId(snapshot.profiles[0].id);
  }, [snapshot, profileId]);
  useEffect(() => {
    if (profileId) void call('site:cookies', profileId, null).then((list) => setCookies(list.length));
  }, [profileId, done]);
  if (!settings || !snapshot) return null;
  const byOrigin = perms.reduce<Record<string, PermissionRecord[]>>((acc, p) => ((acc[p.origin] ??= []).push(p), acc), {});
  const flash = (text: string) => {
    setDone(text);
    setTimeout(() => setDone(null), 2500);
  };
  return (
    <>
      <Section title="Privacy">
        <Field label="Ask sites not to sell or share my data" hint="Sends the Global Privacy Control signal.">
          <Toggle checked={settings.privacy.sendGlobalPrivacyControl} onChange={(v) => void update({ privacy: { sendGlobalPrivacyControl: v } })} />
        </Field>
        <Field label="Warn before opening sites without HTTPS">
          <Toggle checked={settings.privacy.httpsWarning} onChange={(v) => void update({ privacy: { httpsWarning: v } })} />
        </Field>
        <Field label="Clear cookies and site data when Aether closes">
          <Toggle checked={settings.privacy.clearOnExit} onChange={(v) => void update({ privacy: { clearOnExit: v } })} />
        </Field>
      </Section>
      <Section title="Cookies and cached files" description={done ?? undefined}>
        <Field label="Profile">
          <select className="ae-input !w-48" value={profileId} onChange={(e) => setProfileId(e.target.value)}>
            {snapshot.profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Cookies" hint={cookies === null ? '' : `${cookies} cookies stored`}>
          <button className="ae-btn subtle" onClick={() => void call('site:clearCookies', profileId, null).then(() => flash('Cookies cleared'))}>
            Clear cookies
          </button>
        </Field>
        <Field label="Cached images and files">
          <button className="ae-btn subtle" onClick={() => void call('site:clearCache', profileId).then(() => flash('Cache cleared'))}>
            Clear cache
          </button>
        </Field>
        <Field label="Browsing history">
          <a className="ae-btn subtle" href="aether://history/">
            Manage history
          </a>
        </Field>
      </Section>
      <Section
        title="Site permissions"
        description="Sites ask before using your camera, microphone, location or notifications. Your answers are listed here."
        actions={
          perms.length ? (
            <button className="ae-btn subtle" onClick={() => void call('permissions:clear', null).then(reload)}>
              Reset all
            </button>
          ) : undefined
        }
      >
        {Object.keys(byOrigin).length === 0 ? <div className="text-sm text-muted py-3">No saved permissions.</div> : null}
        {Object.entries(byOrigin).map(([origin, list]) => (
          <div key={origin} className="py-3 border-b border-ae-border last:border-0">
            <div className="flex items-center">
              <span className="text-sm font-medium flex-1">{origin}</span>
              <button className="ae-btn subtle !h-7 text-xs" onClick={() => void call('permissions:clear', origin).then(reload)}>
                Reset
              </button>
            </div>
            <div className="flex flex-wrap gap-3 mt-2">
              {list.map((p) => (
                <label key={p.permission} className="flex items-center gap-2 text-xs">
                  {p.permission}
                  <select
                    className="ae-input !h-7 !w-24 !text-xs"
                    value={p.decision}
                    onChange={(e) => void call('permissions:set', origin, p.permission, e.target.value as PermissionDecision).then(reload)}
                  >
                    <option value="allow">Allow</option>
                    <option value="deny">Block</option>
                    <option value="ask">Ask</option>
                  </select>
                </label>
              ))}
            </div>
          </div>
        ))}
      </Section>
      <Section title="Protections that are always on">
        <ul className="text-sm text-muted list-disc pl-5 space-y-1 py-2">
          <li>Web pages run in Chromium’s sandbox with context isolation and no Node.js access.</li>
          <li>Certificate errors stop the page; Aether has no option to ignore them.</li>
          <li>Pop-ups and new windows can only open web addresses, never local programs.</li>
          <li>API keys are encrypted with your system keychain.</li>
        </ul>
      </Section>
    </>
  );
}

function Downloads() {
  const settings = useCore((s) => s.settings);
  const update = useCore((s) => s.updateSettings);
  if (!settings) return null;
  return (
    <Section title="Downloads">
      <Field label="Ask where to save each file">
        <Toggle checked={settings.downloads.askWhereToSave} onChange={(v) => void update({ downloads: { askWhereToSave: v } })} />
      </Field>
      <Field label="Download folder" hint={settings.downloads.directory ?? 'Your system Downloads folder'}>
        {settings.downloads.directory ? (
          <button className="ae-btn subtle" onClick={() => void update({ downloads: { directory: null } })}>
            Use default
          </button>
        ) : null}
      </Field>
    </Section>
  );
}

function AiSettings() {
  const settings = useCore((s) => s.settings);
  const replace = useCore((s) => s.replaceSection);
  const [keys, setKeys] = useState<Record<string, boolean>>({});
  const [draftKeys, setDraftKeys] = useState<Record<string, string>>({});
  const [encryption, setEncryption] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statuses, setStatuses] = useState<Record<string, AiConnectionStatus>>({});
  const [checking, setChecking] = useState<Record<string, boolean>>({});
  const [detected, setDetected] = useState<AiDetectedServer[] | null>(null);
  const providers = settings?.ai.providers;
  useEffect(() => on('ai:status', (s) => setStatuses((all) => ({ ...all, [s.providerId]: s }))), []);
  useEffect(() => {
    void call('ai:encryptionAvailable').then(setEncryption);
    if (!providers) return;
    void Promise.all(providers.map(async (p) => [p.id, await call('ai:hasKey', p.id)] as const)).then((entries) => setKeys(Object.fromEntries(entries)));
  }, [providers]);
  if (!settings) return null;
  const ai = settings.ai;
  const save = (next: AiProviderConfig[], active = ai.activeProviderId) => replace('ai', { ...ai, providers: next, activeProviderId: active }).catch((e) => setError(errorText(e)));
  const add = (kind: AiProviderKind, baseUrl?: string) => {
    const id = `${kind}-${Math.random().toString(36).slice(2, 8)}`;
    void save([...ai.providers, newProviderConfig(id, kind, baseUrl ? { baseUrl } : {})], ai.activeProviderId ?? id);
  };
  const check = async (id: string) => {
    setChecking((c) => ({ ...c, [id]: true }));
    try {
      const status = await call('ai:check', id);
      setStatuses((all) => ({ ...all, [id]: status }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setChecking((c) => ({ ...c, [id]: false }));
    }
  };
  const update = (id: string, change: (p: AiProviderConfig) => AiProviderConfig) => void save(ai.providers.map((x) => (x.id === id ? change(x) : x)));
  return (
    <>
      <Section title="AI assistant" description="You pick the provider and the model. Aether only sends what you type, and a page’s text only when you choose to include it.">
        <Field
          label="Ask before sending page content off this computer"
          hint="Applies to servers on your private network (for example your home PC over Tailscale) and on the internet. A server on this computer keeps everything here."
        >
          <Toggle checked={ai.confirmBeforeSendingPage} onChange={(v) => void replace('ai', { ...ai, confirmBeforeSendingPage: v })} />
        </Field>
        <Field label="Longest page text to send">
          <Select
            value={String(ai.maxPageCharacters)}
            options={[
              { value: '8000', label: '8,000 characters' },
              { value: '24000', label: '24,000 characters' },
              { value: '60000', label: '60,000 characters' },
              { value: '120000', label: '120,000 characters' },
            ]}
            onChange={(v) => void replace('ai', { ...ai, maxPageCharacters: Number(v) })}
          />
        </Field>
        {!encryption ? <p className="text-xs text-[var(--ae-warning)] py-2">System encryption is not available, so API keys cannot be stored on this computer.</p> : null}
      </Section>
      <Section
        title="Connections"
        actions={
          <div className="flex gap-2">
          <button className="ae-btn subtle" onClick={() => void call('ai:detectLocal').then(setDetected).catch((e) => setError(errorText(e)))}>
            Find local servers
          </button>
          <select className="ae-input !w-48" value="" onChange={(e) => e.target.value && add(e.target.value as AiProviderKind)} aria-label="Add provider">
            <option value="">Add provider…</option>
            {AI_PROVIDER_KINDS.map((p) => (
              <option key={p.kind} value={p.kind}>
                {p.name}
              </option>
            ))}
          </select>
          </div>
        }
      >
        {error ? <div className="text-sm text-[var(--ae-danger)] mb-2">{error}</div> : null}
        {detected ? (
          <div className="text-sm py-2 flex flex-col gap-1.5">
            {detected.length === 0 ? <span className="text-muted">No LM Studio, Ollama or llama.cpp server answered on this computer’s usual ports.</span> : null}
            {detected.map((d) => {
              const known = ai.providers.some((p) => p.baseUrl.replace(/\/+$/, '') === d.baseUrl);
              return (
                <div key={d.baseUrl} className="flex items-center gap-2">
                  <span className="flex-1">
                    {d.name} at {d.baseUrl} · {d.models.length} model{d.models.length === 1 ? '' : 's'}
                  </span>
                  <button className="ae-btn subtle" disabled={known} onClick={() => add(d.kind, d.baseUrl)}>
                    {known ? 'Added' : 'Add'}
                  </button>
                </div>
              );
            })}
          </div>
        ) : null}
        {ai.providers.length === 0 ? <div className="text-sm text-muted py-3">No providers yet.</div> : null}
        {ai.providers.map((p) => (
          <div key={p.id} className="py-3 border-b border-ae-border last:border-0 flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <input type="radio" name="active-provider" checked={ai.activeProviderId === p.id} onChange={() => void save(ai.providers, p.id)} aria-label="Use this provider" />
              <input className="ae-input !w-48" defaultValue={p.name} onBlur={(e) => void save(ai.providers.map((x) => (x.id === p.id ? { ...x, name: e.target.value.trim() || x.name } : x)))} />
              <span className="text-xs text-muted">{AI_PROVIDER_KINDS.find((k) => k.kind === p.kind)?.name}</span>
              <button
                className="ae-icon-btn ml-auto"
                aria-label={`Remove ${p.name}`}
                onClick={async () => {
                  await call('ai:removeKey', p.id);
                  const next = ai.providers.filter((x) => x.id !== p.id);
                  void save(next, ai.activeProviderId === p.id ? (next[0]?.id ?? null) : ai.activeProviderId);
                }}
              >
                <Trash2 />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input className="ae-input" defaultValue={p.baseUrl} placeholder="Server address" aria-label="Server address" onBlur={(e) => update(p.id, (x) => ({ ...x, baseUrl: e.target.value.trim() }))} />
              {statuses[p.id]?.models.length ? (
                <select className="ae-input" value={p.model} aria-label="Model" onChange={(e) => update(p.id, (x) => ({ ...x, model: e.target.value }))}>
                  {!statuses[p.id]!.models.some((m) => m.id === p.model) ? <option value={p.model}>{p.model || 'Choose a model'}</option> : null}
                  {statuses[p.id]!.models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {modelLabel(m)}
                    </option>
                  ))}
                </select>
              ) : (
                <input className="ae-input" key={p.model} defaultValue={p.model} placeholder="Model" aria-label="Model" onBlur={(e) => update(p.id, (x) => ({ ...x, model: e.target.value.trim() }))} />
              )}
            </div>
            <div className="flex items-center gap-2 text-xs">
              <button className="ae-btn subtle" onClick={() => void check(p.id)} disabled={checking[p.id]}>
                {checking[p.id] ? 'Checking…' : 'Check connection'}
              </button>
              <span className="text-muted">
                <NetworkNote baseUrl={p.baseUrl} />
              </span>
              {statuses[p.id] || checking[p.id] ? (
                <span className="flex items-center gap-1.5 text-muted">
                  <StatusDot status={statuses[p.id] ?? null} />
                  {statusText(statuses[p.id] ?? null, !!checking[p.id])}
                </span>
              ) : null}
            </div>
            {statuses[p.id] && statuses[p.id]!.state !== 'online' && statuses[p.id]!.message ? (
              <div className="text-xs text-muted flex flex-col gap-1">
                <span>{statuses[p.id]!.message}</span>
                {statuses[p.id]!.state === 'offline' ? <StartServerSteps kind={p.kind} baseUrl={p.baseUrl} /> : null}
              </div>
            ) : null}
            <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
              <span>Time limits (seconds):</span>
              {(
                [
                  ['connectSec', 'Connect', 1, 120],
                  ['firstTokenSec', 'First token', 5, 1800],
                  ['idleSec', 'Pause in answer', 5, 1800],
                ] as const
              ).map(([field, label, min, max]) => (
                <label key={field} className="flex items-center gap-1.5">
                  {label}
                  <input
                    className="ae-input !w-20 !h-7"
                    type="number"
                    min={min}
                    max={max}
                    defaultValue={p.timeouts[field]}
                    aria-label={`${label} time limit in seconds`}
                    onBlur={(e) => {
                      const value = Math.round(Number(e.target.value));
                      if (Number.isFinite(value) && value >= min && value <= max) update(p.id, (x) => ({ ...x, timeouts: { ...x.timeouts, [field]: value } }));
                      else e.target.value = String(p.timeouts[field]);
                    }}
                  />
                </label>
              ))}
            </div>
            <ModelParameters provider={p} onChange={(params) => update(p.id, (x) => ({ ...x, params }))} />
            {KEY_REQUIRED[p.kind] || KEY_OPTIONAL[p.kind] ? (
              <div className="flex gap-2 items-center">
                <input
                  className="ae-input flex-1"
                  type="password"
                  autoComplete="off"
                  placeholder={keys[p.id] ? 'Key saved. Type a new one to replace it.' : KEY_REQUIRED[p.kind] ? 'API key' : p.kind === 'lmstudio' ? 'API token (only if LM Studio requires authentication)' : 'API key (optional)'}
                  aria-label="API key"
                  value={draftKeys[p.id] ?? ''}
                  onChange={(e) => setDraftKeys({ ...draftKeys, [p.id]: e.target.value })}
                />
                <button
                  className="ae-btn subtle"
                  disabled={!draftKeys[p.id]?.trim() || !encryption}
                  onClick={async () => {
                    try {
                      await call('ai:setKey', p.id, (draftKeys[p.id] ?? '').trim());
                      setDraftKeys({ ...draftKeys, [p.id]: '' });
                      setKeys({ ...keys, [p.id]: true });
                    } catch (e) {
                      setError(errorText(e));
                    }
                  }}
                >
                  Save key
                </button>
                {keys[p.id] ? (
                  <button className="ae-btn subtle" onClick={() => void call('ai:removeKey', p.id).then(() => setKeys({ ...keys, [p.id]: false }))}>
                    Remove key
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        ))}
      </Section>
      <AiModesSettings />
    </>
  );
}

function ShortcutRecorder({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  const [recording, setRecording] = useState(false);
  useEffect(() => {
    if (!recording) return;
    void call('shortcuts:recording', true);
    return () => void call('shortcuts:recording', false);
  }, [recording]);
  return (
    <div className="flex items-center gap-1.5">
      <button
        className={`ae-btn !h-8 min-w-[130px] ${recording ? 'primary' : 'subtle'}`}
        onClick={() => setRecording(!recording)}
        onBlur={() => setRecording(false)}
        onKeyDown={(e) => {
          if (!recording) return;
          e.preventDefault();
          if (e.key === 'Escape') {
            setRecording(false);
            return;
          }
          const accel = acceleratorFromInput({ key: e.key, code: e.code, control: e.ctrlKey, meta: e.metaKey, shift: e.shiftKey, alt: e.altKey }, platform);
          if (accel) {
            onChange(accel);
            setRecording(false);
          }
        }}
      >
        {recording ? 'Press keys…' : value ? formatAccelerator(value, platform) : 'Not set'}
      </button>
      {value ? (
        <button className="ae-icon-btn !w-7 !h-7" aria-label="Clear shortcut" onClick={() => onChange(null)}>
          <Trash2 size={14} />
        </button>
      ) : null}
    </div>
  );
}

function Shortcuts() {
  const settings = useCore((s) => s.settings);
  const replace = useCore((s) => s.replaceSection);
  const [filter, setFilter] = useState('');
  const effective = useMemo(() => (settings ? effectiveKeybindings(settings, platform) : null), [settings]);
  if (!settings || !effective) return null;
  const conflicts = (id: CommandId, accel: string | null) => (accel ? COMMANDS.filter((c) => c.id !== id && effective[c.id] === accel).map((c) => c.title) : []);
  const set = (id: CommandId, accel: string | null) => void replace('keybindings', { ...settings.keybindings, [id]: accel });
  const categories = [...new Set(COMMANDS.map((c) => c.category))];
  return (
    <Section
      title="Keyboard shortcuts"
      description="Click a shortcut and press the new keys. Esc cancels."
      actions={
        <div className="flex gap-2">
          <input className="ae-input !w-52" placeholder="Filter" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <button className="ae-btn subtle" onClick={() => void call('settings:reset', 'keybindings')}>
            <RotateCcw /> Reset all
          </button>
        </div>
      }
    >
      {categories.map((cat) => {
        const list = COMMANDS.filter((c) => c.category === cat && c.title.toLowerCase().includes(filter.toLowerCase()));
        if (!list.length) return null;
        return (
          <div key={cat} className="mb-3">
            <div className="text-xs uppercase tracking-wide text-muted pt-3 pb-1">{cat}</div>
            {list.map((c) => {
              const clash = conflicts(c.id, effective[c.id]);
              return (
                <Field key={c.id} label={c.title} hint={clash.length ? `Also used by: ${clash.join(', ')}` : undefined}>
                  <ShortcutRecorder value={effective[c.id]} onChange={(v) => set(c.id, v)} />
                  {settings.keybindings[c.id] !== undefined ? (
                    <button
                      className="ae-icon-btn !w-7 !h-7"
                      aria-label="Restore default"
                      title="Restore default"
                      onClick={() => {
                        const next = { ...settings.keybindings };
                        delete next[c.id];
                        void replace('keybindings', next);
                      }}
                    >
                      <RotateCcw size={14} />
                    </button>
                  ) : null}
                </Field>
              );
            })}
          </div>
        );
      })}
    </Section>
  );
}

function Developer() {
  const settings = useCore((s) => s.settings);
  const update = useCore((s) => s.updateSettings);
  if (!settings) return null;
  return (
    <Section title="Dev Studio" description="Adds the Dev Studio button to the toolbar. The panel has page info with SEO and Open Graph tags, console errors, speed figures, an accessibility check, temporary CSS, responsive sizes, visual comparison, colour tools and more.">
      <Field label="Show Dev Studio">
        <Toggle
          checked={settings.developer.enabled}
          onChange={(enabled) => {
            const items = settings.appearance.toolbarItems.filter((i) => i !== 'devmode');
            void update({ developer: { enabled }, appearance: { toolbarItems: enabled ? [...items.slice(0, -1), 'devmode', ...items.slice(-1)] : items } });
          }}
        />
      </Field>
    </Section>
  );
}

function Backup() {
  const [message, setMessage] = useState<string | null>(null);
  return (
    <Section title="Import, export and reset" description={message ?? undefined}>
      <Field label="Export all settings to a file" hint="API keys are not included.">
        <button className="ae-btn subtle" onClick={() => void call('settings:exportToFile').then((ok) => ok && setMessage('Settings exported'))}>
          <Upload /> Export…
        </button>
      </Field>
      <Field label="Import settings from a file">
        <button
          className="ae-btn subtle"
          onClick={() =>
            void call('settings:importFromFile').then(
              (s) => s && setMessage('Settings imported'),
              (e) => setMessage(errorText(e)),
            )
          }
        >
          <Download /> Import…
        </button>
      </Field>
      <Field label="Reset all settings" hint="Tabs, history and bookmarks are kept.">
        <button
          className="ae-btn danger"
          onClick={() => {
            if (confirm('Reset all settings to their defaults?')) void call('settings:reset').then(() => setMessage('Settings reset'));
          }}
        >
          <RotateCcw /> Reset
        </button>
      </Field>
    </Section>
  );
}

const VIEWS: Record<SectionId, () => ReactNode> = {
  general: General,
  modes: Modes,
  workspaces: Workspaces,
  privacy: Privacy,
  downloads: Downloads,
  ai: AiSettings,
  shortcuts: Shortcuts,
  developer: Developer,
  backup: Backup,
};

export default function Settings() {
  const initial = (location.hash.slice(1) as SectionId) || 'general';
  const [view, setView] = useState<SectionId>(SECTIONS.some((s) => s.id === initial) ? initial : 'general');
  const [query, setQuery] = useState('');
  useEffect(() => {
    const onHash = () => {
      const id = location.hash.slice(1) as SectionId;
      if (SECTIONS.some((s) => s.id === id)) setView(id);
    };
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);
  const View = VIEWS[view];
  const visible = SECTIONS.filter((s) => s.title.toLowerCase().includes(query.toLowerCase()));
  return (
    <div className="max-w-6xl mx-auto px-6 md:px-8 py-10 grid grid-cols-1 md:grid-cols-[230px_1fr] gap-8">
      <nav className="flex flex-col gap-1 md:sticky md:top-10 h-fit">
        <PageHeader title="Settings" />
        <label className="relative mb-2">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input className="ae-input !pl-9" placeholder="Find a section" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        {visible.map((s) => (
          <button
            key={s.id}
            className={`ae-btn !justify-start ${view === s.id ? 'primary' : 'subtle'}`}
            onClick={() => {
              setView(s.id);
              history.replaceState(null, '', `#${s.id}`);
            }}
          >
            <s.icon /> {s.title}
          </button>
        ))}
        <a className="ae-btn subtle !justify-start" href="aether://studio/">
          <Palette /> Aether Studio
        </a>
      </nav>
      <div className="min-w-0">
        <View />
      </div>
    </div>
  );
}
