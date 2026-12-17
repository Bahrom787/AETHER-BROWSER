/**
 * Aether Studio: live appearance editor. Every change is written to settings right away and
 * pushed to all windows, so the real browser around this page is the preview. A small
 * schematic on the right shows the layout at a glance.
 */
import { motion } from 'motion/react';
import { Copy, Download, GripVertical, Image, LayoutPanelLeft, Palette, RotateCcw, Save, Sparkles, SwatchBook, Trash2, Upload } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { TAB_LAYOUTS, TOOLBAR_ITEMS, type Appearance, type Settings, type ToolbarItem } from '@shared/settings';
import { BUILT_IN_THEMES, cloneTheme, findTheme, themeKind, type Theme, type ThemeColors, type ThemeKind } from '@shared/themes';
import { call, platform } from '@common/api';
import { useCore } from '@common/store';
import { resolveTheme } from '@common/theme';
import { Field, Section, Select, Slider, Toggle } from '@common/ui';
import { PageHeader, errorText } from '../Shell';

const TABS = [
  { id: 'themes', title: 'Themes', icon: SwatchBook },
  { id: 'style', title: 'Colour & glass', icon: Palette },
  { id: 'layout', title: 'Layout', icon: LayoutPanelLeft },
  { id: 'background', title: 'Background', icon: Image },
  { id: 'library', title: 'Saved & sharing', icon: Save },
] as const;
type TabId = (typeof TABS)[number]['id'];

const TOOLBAR_LABELS: Record<ToolbarItem, string> = {
  back: 'Back',
  forward: 'Forward',
  reload: 'Reload',
  home: 'Home',
  address: 'Address bar',
  bookmark: 'Bookmark star',
  reader: 'Reader mode',
  media: 'Media Center (shows while a tab plays)',
  downloads: 'Downloads',
  split: 'Split View',
  ai: 'AI assistant',
  devmode: 'Dev Studio',
  extensions: 'Extensions',
  mode: 'Interface mode',
  palette: 'Command palette',
  menu: 'Menu',
};

const TAB_LAYOUT_LABELS: Record<(typeof TAB_LAYOUTS)[number], string> = {
  top: 'Tabs on top',
  bottom: 'Tabs at the bottom',
  left: 'Vertical, left',
  right: 'Vertical, right',
  floating: 'Floating bar',
  icons: 'Icons only',
};

const COLOR_TOKENS: { key: Exclude<keyof ThemeColors, 'gradient'>; label: string }[] = [
  { key: 'base', label: 'Window background' },
  { key: 'surface', label: 'Panel glass' },
  { key: 'surfaceRaised', label: 'Raised surface' },
  { key: 'border', label: 'Borders' },
  { key: 'text', label: 'Text' },
  { key: 'textMuted', label: 'Secondary text' },
  { key: 'accent', label: 'Accent' },
  { key: 'accentText', label: 'Text on accent' },
  { key: 'danger', label: 'Danger' },
  { key: 'success', label: 'Success' },
  { key: 'warning', label: 'Warning' },
];

const COLOR_RE = /^(#[0-9a-fA-F]{3,8}|rgba?\([\d\s.,%]+\))$/;

/** Colour field that accepts hex and rgba(), with a picker for the hex part. */
function TokenInput({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const hex = /^#[0-9a-f]{6}$/i.test(value) ? value : '#888888';
  return (
    <div className="flex items-center gap-2">
      <span className="w-6 h-6 rounded-md border border-ae-border relative overflow-hidden" style={{ background: value }}>
        <input type="color" aria-label={label} className="absolute inset-0 opacity-0 cursor-pointer" value={hex} onChange={(e) => onChange(e.target.value)} />
      </span>
      <input
        className={`ae-input !h-8 !w-44 font-mono !text-xs ${COLOR_RE.test(text) ? '' : '!border-[var(--ae-danger)]'}`}
        value={text}
        aria-label={`${label} value`}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => (COLOR_RE.test(text.trim()) ? onChange(text.trim()) : setText(value))}
      />
    </div>
  );
}

function ThemeCard({ theme, active, systemDark, onPick }: { theme: Theme; active: boolean; systemDark: boolean; onPick: () => void }) {
  const colors = theme.scheme === 'light' || (theme.scheme === 'system' && !systemDark) ? theme.light : theme.dark;
  return (
    <button
      onClick={onPick}
      className={`text-left rounded-[var(--ae-radius-sm)] overflow-hidden border-2 transition-colors ${active ? 'border-[var(--ae-accent)]' : 'border-transparent hover:border-ae-border'}`}
      aria-pressed={active}
    >
      <div className="h-20 relative" style={{ background: `linear-gradient(135deg, ${colors.gradient[0]}, ${colors.gradient[1]}, ${colors.gradient[2]})` }}>
        <div className="absolute left-3 top-3 right-8 h-4 rounded" style={{ background: colors.surface, border: `1px solid ${colors.border}` }} />
        <div className="absolute left-3 top-9 w-10 h-8 rounded" style={{ background: colors.surface, border: `1px solid ${colors.border}` }} />
        <div className="absolute right-3 bottom-3 w-6 h-6 rounded-full" style={{ background: colors.accent }} />
      </div>
      <div className="px-3 py-2 bg-ae-raised">
        <div className="text-[13px] font-medium">{theme.name}</div>
        <div className="text-[11px] text-muted">{theme.builtIn ? 'Built in' : 'Your theme'} · {theme.scheme === 'system' ? 'Light & dark' : theme.scheme}</div>
      </div>
    </button>
  );
}

function ThemeEditor({ theme, onChange, onDelete }: { theme: Theme; onChange: (t: Theme) => void; onDelete: () => void }) {
  const [side, setSide] = useState<'dark' | 'light'>(theme.scheme === 'light' ? 'light' : 'dark');
  const colors = theme[side];
  const setColor = (patch: Partial<ThemeColors>) => onChange({ ...theme, [side]: { ...colors, ...patch } });
  return (
    <Section
      title={`Edit “${theme.name}”`}
      actions={
        <button className="ae-btn danger" onClick={onDelete}>
          <Trash2 /> Delete
        </button>
      }
    >
      <Field label="Name">
        <input className="ae-input !w-56" defaultValue={theme.name} maxLength={64} onBlur={(e) => e.target.value.trim() && onChange({ ...theme, name: e.target.value.trim() })} />
      </Field>
      <Field label="Colour scheme">
        <Select
          value={theme.scheme}
          options={[
            { value: 'system', label: 'Follow the system' },
            { value: 'dark', label: 'Always dark' },
            { value: 'light', label: 'Always light' },
          ]}
          onChange={(scheme) => onChange({ ...theme, scheme })}
        />
      </Field>
      <div className="flex gap-2 py-3">
        {(['dark', 'light'] as const).map((s) => (
          <button key={s} className={`ae-btn ${side === s ? 'primary' : 'subtle'}`} onClick={() => setSide(s)}>
            {s === 'dark' ? 'Dark palette' : 'Light palette'}
          </button>
        ))}
      </div>
      {COLOR_TOKENS.map((t) => (
        <Field key={t.key} label={t.label}>
          <TokenInput label={t.label} value={colors[t.key]} onChange={(v) => setColor({ [t.key]: v })} />
        </Field>
      ))}
      <Field label="Background gradient" wide>
        <div className="flex flex-wrap gap-3">
          {colors.gradient.map((c, i) => (
            <TokenInput
              key={i}
              label={`Gradient colour ${i + 1}`}
              value={c}
              onChange={(v) => {
                const g = [...colors.gradient] as [string, string, string];
                g[i] = v;
                setColor({ gradient: g });
              }}
            />
          ))}
        </div>
      </Field>
      <Field label="Glass saturation">
        <div className="w-56">
          <Slider value={theme.glass.saturation} min={0.5} max={3} step={0.05} onChange={(v) => onChange({ ...theme, glass: { ...theme.glass, saturation: v } })} format={(v) => v.toFixed(2)} />
        </div>
      </Field>
    </Section>
  );
}

function Themes() {
  const settings = useCore((s) => s.settings) as Settings;
  const systemDark = useCore((s) => s.systemDark);
  const update = useCore((s) => s.updateSettings);
  const replace = useCore((s) => s.replaceSection);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<ThemeKind | 'all' | 'mine'>('all');
  const [query, setQuery] = useState('');
  const a = settings.appearance;
  const custom = a.customThemes as Theme[];
  const current = findTheme(a.themeId, custom);
  const shown = [...BUILT_IN_THEMES, ...custom].filter(
    (t) => (kind === 'all' || (kind === 'mine' ? !t.builtIn : themeKind(t) === kind)) && t.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const setAppearance = (next: Appearance) => replace('appearance', next).catch((e) => setError(errorText(e)));
  const duplicate = () => {
    const id = `custom-${Math.random().toString(36).slice(2, 8)}`;
    const copy = cloneTheme(current, id, `${current.name} copy`);
    void setAppearance({ ...a, customThemes: [...custom, copy], themeId: id });
  };
  return (
    <>
      {error ? <div className="mb-3 text-sm text-[var(--ae-danger)]">{error}</div> : null}
      <Section
        title="Theme"
        description="Pick a theme: it applies at once, so you see it on the whole browser. Duplicate one to make it your own."
        actions={
          <button className="ae-btn subtle" onClick={duplicate}>
            <Copy /> Duplicate current
          </button>
        }
      >
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {(
            [
              ['all', 'All'],
              ['dark', 'Dark'],
              ['light', 'Light'],
              ['both', 'Light & dark'],
              ['mine', 'Yours'],
            ] as const
          ).map(([id, label]) => (
            <button key={id} className={`ae-btn ${kind === id ? 'primary' : 'subtle'}`} aria-pressed={kind === id} onClick={() => setKind(id)}>
              {label}
            </button>
          ))}
          <input className="ae-input !w-48 ml-auto" type="search" placeholder="Find a theme" aria-label="Find a theme" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        {shown.length === 0 ? <p className="text-sm text-muted pt-3">No theme matches. Duplicate one to make your own.</p> : null}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-3 pt-2" data-testid="theme-gallery">
          {shown.map((t) => (
            <ThemeCard key={t.id} theme={t} active={a.themeId === t.id} systemDark={systemDark} onPick={() => void update({ appearance: { themeId: t.id } })} />
          ))}
        </div>
      </Section>
      <Section title="Light and dark">
        <Field label="Colour mode" hint="Applies to themes that have both a light and a dark palette.">
          <Select
            value={a.colorMode}
            options={[
              { value: 'system', label: 'Match the system' },
              { value: 'dark', label: 'Dark' },
              { value: 'light', label: 'Light' },
            ]}
            onChange={(colorMode) => void update({ appearance: { colorMode } })}
          />
        </Field>
      </Section>
      {!current.builtIn ? (
        <ThemeEditor
          key={current.id}
          theme={current}
          onChange={(t) => void setAppearance({ ...a, customThemes: custom.map((x) => (x.id === t.id ? t : x)) })}
          onDelete={() => void setAppearance({ ...a, customThemes: custom.filter((x) => x.id !== current.id), themeId: 'liquid-glass' })}
        />
      ) : null}
    </>
  );
}

function Style() {
  const settings = useCore((s) => s.settings) as Settings;
  const systemDark = useCore((s) => s.systemDark);
  const update = useCore((s) => s.updateSettings);
  const a = settings.appearance;
  const set = (patch: Partial<Appearance>) => void update({ appearance: patch });
  const themeAccent = resolveTheme({ ...settings, appearance: { ...a, accent: null } }, systemDark).colors.accent;
  return (
    <>
      <Section title="Colour">
        <Field label="Accent colour" hint="Leave on the theme’s accent, or pick your own.">
          <Toggle checked={a.accent !== null} onChange={(on) => set({ accent: on ? themeAccent : null })} label="Custom accent" />
          {a.accent !== null ? <TokenInput label="Accent" value={a.accent} onChange={(accent) => set({ accent })} /> : null}
        </Field>
        <div className="flex gap-2 py-3">
          {['#7c9cff', '#a78bfa', '#f472b6', '#fb7185', '#fb923c', '#fbbf24', '#4ade80', '#2dd4bf', '#38bdf8', '#e2e8f0'].map((c) => (
            <button key={c} aria-label={`Accent ${c}`} className="w-7 h-7 rounded-full border-2" style={{ background: c, borderColor: a.accent === c ? 'var(--ae-text)' : 'transparent' }} onClick={() => set({ accent: c })} />
          ))}
        </div>
      </Section>
      <Section title="Glass">
        <Field label="Transparency" hint="How much of the background shows through panels.">
          <div className="w-60">
            <Slider value={a.transparency} min={0} max={1} step={0.01} onChange={(transparency) => set({ transparency })} format={(v) => `${Math.round(v * 100)}%`} />
          </div>
        </Field>
        <Field label="Blur">
          <div className="w-60">
            <Slider value={a.blur} min={0} max={80} onChange={(blur) => set({ blur })} format={(v) => `${v}px`} />
          </div>
        </Field>
        <Field label="Corner radius">
          <div className="w-60">
            <Slider value={a.radius} min={0} max={32} onChange={(radius) => set({ radius })} format={(v) => `${v}px`} />
          </div>
        </Field>
        <Field label="Page corner radius">
          <div className="w-60">
            <Slider value={a.pageCornerRadius} min={0} max={24} onChange={(pageCornerRadius) => set({ pageCornerRadius })} format={(v) => `${v}px`} />
          </div>
        </Field>
        <Field label="Button style">
          <Select
            value={a.buttonStyle}
            options={[
              { value: 'glass', label: 'Glass' },
              { value: 'solid', label: 'Solid' },
              { value: 'outline', label: 'Outline' },
              { value: 'minimal', label: 'Minimal' },
            ]}
            onChange={(buttonStyle) => set({ buttonStyle })}
          />
        </Field>
        <Field label="System material" hint="Mica and Acrylic need Windows 11; vibrancy is macOS only. Applies after restart.">
          <Select
            value={a.nativeMaterial}
            options={[
              { value: 'auto', label: 'Automatic' },
              ...(platform === 'win32'
                ? [
                    { value: 'mica' as const, label: 'Mica' },
                    { value: 'acrylic' as const, label: 'Acrylic' },
                  ]
                : []),
              ...(platform === 'darwin' ? [{ value: 'vibrancy' as const, label: 'Vibrancy' }] : []),
              { value: 'none', label: 'None' },
            ]}
            onChange={(nativeMaterial) => set({ nativeMaterial })}
          />
        </Field>
      </Section>
      <Section title="Type and size">
        <Field label="Font">
          <Select
            value={a.font}
            options={[
              { value: 'inter', label: 'Inter' },
              { value: 'system', label: 'System' },
              { value: 'serif', label: 'Serif' },
              { value: 'mono', label: 'Monospace' },
            ]}
            onChange={(font) => set({ font })}
          />
        </Field>
        <Field label="Interface scale">
          <div className="w-60">
            <Slider value={a.uiScale} min={0.8} max={1.4} step={0.05} onChange={(uiScale) => set({ uiScale })} format={(v) => `${Math.round(v * 100)}%`} />
          </div>
        </Field>
        <Field label="Icon size">
          <div className="w-60">
            <Slider value={a.iconSize} min={12} max={24} onChange={(iconSize) => set({ iconSize })} format={(v) => `${v}px`} />
          </div>
        </Field>
      </Section>
      <Section title="Motion">
        <Field label="Animation speed" hint="0 turns animations off.">
          <div className="w-60">
            <Slider value={a.animationSpeed} min={0} max={2} step={0.1} onChange={(animationSpeed) => set({ animationSpeed })} format={(v) => (v === 0 ? 'Off' : `${v.toFixed(1)}×`)} />
          </div>
        </Field>
        <Field label="Reduce motion">
          <Toggle checked={a.reduceMotion} onChange={(reduceMotion) => set({ reduceMotion })} />
        </Field>
      </Section>
    </>
  );
}

function ToolbarEditor({ items, onChange }: { items: ToolbarItem[]; onChange: (items: ToolbarItem[]) => void }) {
  const [dragging, setDragging] = useState<ToolbarItem | null>(null);
  const hidden = TOOLBAR_ITEMS.filter((i) => !items.includes(i));
  const move = (item: ToolbarItem, before: ToolbarItem | null) => {
    const rest = items.filter((i) => i !== item);
    const index = before ? rest.indexOf(before) : rest.length;
    rest.splice(index < 0 ? rest.length : index, 0, item);
    onChange(rest);
  };
  return (
    <div className="flex flex-col gap-3 py-2">
      <div
        className="flex flex-wrap gap-2 p-2 rounded-[var(--ae-radius-sm)] bg-ae-raised min-h-12"
        onDragOver={(e) => e.preventDefault()}
        onDrop={() => dragging && move(dragging, null)}
        aria-label="Toolbar buttons, in order"
      >
        {items.map((item) => (
          <div
            key={item}
            draggable
            onDragStart={() => setDragging(item)}
            onDragEnd={() => setDragging(null)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.stopPropagation();
              if (dragging && dragging !== item) move(dragging, item);
            }}
            className={`flex items-center gap-1 px-2 h-8 rounded-md border border-ae-border bg-[var(--ae-surface-solid)] text-xs cursor-grab ${dragging === item ? 'opacity-40' : ''}`}
          >
            <GripVertical size={12} className="text-muted" />
            {TOOLBAR_LABELS[item]}
            {item !== 'address' ? (
              <button className="ml-1 text-muted hover:text-ae-text" aria-label={`Hide ${TOOLBAR_LABELS[item]}`} onClick={() => onChange(items.filter((i) => i !== item))}>
                ×
              </button>
            ) : null}
          </div>
        ))}
      </div>
      {hidden.length ? (
        <div className="flex flex-wrap gap-2 items-center">
          <span className="text-xs text-muted">Add:</span>
          {hidden.map((item) => (
            <button key={item} className="ae-btn subtle !h-7 text-xs" onClick={() => onChange([...items.slice(0, -1), item, ...items.slice(-1)])}>
              + {TOOLBAR_LABELS[item]}
            </button>
          ))}
        </div>
      ) : null}
      <p className="text-xs text-muted">Drag to reorder. The address bar always stays.</p>
    </div>
  );
}

function LayoutTab() {
  const settings = useCore((s) => s.settings) as Settings;
  const update = useCore((s) => s.updateSettings);
  const replace = useCore((s) => s.replaceSection);
  const a = settings.appearance;
  const set = (patch: Partial<Appearance>) => void update({ appearance: patch });
  return (
    <>
      <Section title="Tabs">
        <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2 py-2">
          {TAB_LAYOUTS.map((l) => (
            <button
              key={l}
              className={`p-3 rounded-[var(--ae-radius-sm)] border text-left ${a.tabLayout === l ? 'border-[var(--ae-accent)] bg-[var(--ae-accent-soft)]' : 'border-ae-border hover:bg-ae-raised'}`}
              onClick={() => set({ tabLayout: l })}
            >
              <MiniLayout tabLayout={l} address={a.addressBarPosition} />
              <div className="text-xs mt-2">{TAB_LAYOUT_LABELS[l]}</div>
            </button>
          ))}
        </div>
        <Field label="Tab height">
          <div className="w-60">
            <Slider value={a.tabHeight} min={26} max={44} onChange={(tabHeight) => set({ tabHeight })} format={(v) => `${v}px`} />
          </div>
        </Field>
      </Section>
      <Section title="Panels">
        <Field label="Address bar position">
          <Select
            value={a.addressBarPosition}
            options={[
              { value: 'top', label: 'Top' },
              { value: 'bottom', label: 'Bottom' },
              { value: 'sidebar', label: 'In the sidebar' },
            ]}
            onChange={(addressBarPosition) => set({ addressBarPosition })}
          />
        </Field>
        <Field label="Sidebar width">
          <div className="w-60">
            <Slider value={a.sidebarWidth} min={180} max={420} onChange={(sidebarWidth) => set({ sidebarWidth })} format={(v) => `${v}px`} />
          </div>
        </Field>
        <Field label="Toolbar height">
          <div className="w-60">
            <Slider value={a.toolbarHeight} min={32} max={56} onChange={(toolbarHeight) => set({ toolbarHeight })} format={(v) => `${v}px`} />
          </div>
        </Field>
        <Field label="Window buttons" hint={platform === 'darwin' ? 'Native keeps the macOS traffic lights.' : 'Native keeps the system buttons, including Snap Layouts on Windows 11.'}>
          <Select
            value={a.windowControls}
            options={[
              { value: 'native', label: 'Native' },
              { value: 'left', label: 'Aether, on the left' },
              { value: 'right', label: 'Aether, on the right' },
            ]}
            onChange={(windowControls) => set({ windowControls })}
          />
        </Field>
        <Field label="Show sidebar">
          <Toggle checked={settings.layout.sidebarVisible} onChange={(v) => void update({ layout: { sidebarVisible: v } })} />
        </Field>
        <Field label="Sidebar on the right">
          <Toggle checked={settings.layout.sidebarSide === 'right'} onChange={(v) => void update({ layout: { sidebarSide: v ? 'right' : 'left' } })} />
        </Field>
      </Section>
      <Section title="Toolbar">
        <ToolbarEditor items={a.toolbarItems} onChange={(toolbarItems) => void replace('appearance', { ...a, toolbarItems })} />
      </Section>
    </>
  );
}

function Background() {
  const settings = useCore((s) => s.settings) as Settings;
  const update = useCore((s) => s.updateSettings);
  const [error, setError] = useState<string | null>(null);
  const a = settings.appearance;
  const bg = a.background;
  const setBg = (patch: Partial<Appearance['background']>) => void update({ appearance: { background: { ...bg, ...patch } } });
  return (
    <Section title="Window background" description="Shown behind the glass panels and on the new tab page.">
      {error ? <div className="text-sm text-[var(--ae-danger)] mb-2">{error}</div> : null}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(110px,1fr))] gap-2 py-2">
        {(['shader', 'gradient', 'solid', 'image', 'video'] as const).map((type) => (
          <button
            key={type}
            className={`ae-btn ${bg.type === type ? 'primary' : 'subtle'}`}
            onClick={async () => {
              if (type === 'image' || type === 'video') {
                try {
                  const picked = await call('media:pickWallpaper');
                  if (picked) setBg({ type: picked.type, value: picked.id });
                } catch (e) {
                  setError(errorText(e));
                }
                return;
              }
              setBg({ type, value: type === 'solid' ? bg.value || '#101318' : '' });
            }}
          >
            {type === 'shader' ? 'Liquid' : type[0]!.toUpperCase() + type.slice(1)}
          </button>
        ))}
      </div>
      {bg.type === 'solid' ? (
        <Field label="Colour">
          <TokenInput label="Background colour" value={COLOR_RE.test(bg.value) ? bg.value : '#101318'} onChange={(value) => setBg({ value })} />
        </Field>
      ) : null}
      <Field label="Dim" hint="Darkens the background so text stays readable.">
        <div className="w-60">
          <Slider value={bg.dim} min={0} max={0.9} step={0.05} onChange={(dim) => setBg({ dim })} format={(v) => `${Math.round(v * 100)}%`} />
        </div>
      </Field>
      <Field label="Pause animated backgrounds when the window is not in focus">
        <Toggle checked={settings.performance.pauseBackgroundAnimations} onChange={(v) => void update({ performance: { pauseBackgroundAnimations: v } })} />
      </Field>
      <Field label="Heavy visual effects" hint="Turn off on slower computers: blur and the liquid background are simplified.">
        <Toggle checked={settings.performance.heavyEffects} onChange={(v) => void update({ performance: { heavyEffects: v } })} />
      </Field>
    </Section>
  );
}

function Library() {
  const settings = useCore((s) => s.settings) as Settings;
  const replace = useCore((s) => s.replaceSection);
  const [name, setName] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const a = settings.appearance;
  const saveCurrent = () => {
    const { customThemes: _omit, ...rest } = a;
    void replace('savedThemes', [...settings.savedThemes, { id: `look-${Date.now().toString(36)}`, name: name.trim() || 'My look', appearance: rest }]);
    setName('');
  };
  const exportJson = async () => {
    const json = await call('settings:exportAppearance');
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'aether-appearance.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  return (
    <>
      <Section title="Saved looks" description="A look stores every Studio setting so you can switch between them in one click.">
        <div className="flex gap-2 py-2">
          <input className="ae-input !w-64" placeholder="Name this look" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
          <button className="ae-btn primary" onClick={saveCurrent}>
            <Save /> Save current look
          </button>
        </div>
        {settings.savedThemes.length === 0 ? <div className="text-sm text-muted py-2">Nothing saved yet.</div> : null}
        {settings.savedThemes.map((look) => (
          <Field key={look.id} label={look.name}>
            <button
              className="ae-btn subtle"
              onClick={() =>
                void replace('appearance', { ...a, ...(look.appearance as Partial<Appearance>), customThemes: a.customThemes }).catch((e) => setMessage(errorText(e)))
              }
            >
              Apply
            </button>
            <button className="ae-icon-btn" aria-label={`Delete ${look.name}`} onClick={() => void replace('savedThemes', settings.savedThemes.filter((x) => x.id !== look.id))}>
              <Trash2 />
            </button>
          </Field>
        ))}
      </Section>
      <Section title="Share" description={message ?? 'Export your look as a JSON file, or import one. Files are checked before anything is applied.'}>
        <div className="flex gap-2 py-2">
          <button className="ae-btn subtle" onClick={() => void exportJson()}>
            <Download /> Export JSON
          </button>
          <button
            className="ae-btn subtle"
            onClick={async () => {
              await navigator.clipboard.writeText(await call('settings:exportAppearance'));
              setMessage('Copied to the clipboard');
            }}
          >
            <Copy /> Copy JSON
          </button>
          <button className="ae-btn subtle" onClick={() => fileRef.current?.click()}>
            <Upload /> Import JSON
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              if (file.size > 512 * 1024) {
                setMessage('That file is too large to be an appearance file.');
                return;
              }
              try {
                await call('settings:importAppearance', await file.text());
                setMessage(`Imported ${file.name}`);
              } catch (err) {
                setMessage(`Could not import: ${errorText(err)}`);
              }
            }}
          />
        </div>
      </Section>
      <Section title="Reset">
        <Field label="Reset appearance to the defaults" hint="Your own themes and saved looks are kept.">
          <button
            className="ae-btn danger"
            onClick={async () => {
              const custom = a.customThemes;
              const next = await call('settings:reset', 'appearance');
              await replace('appearance', { ...next.appearance, customThemes: custom });
              setMessage('Appearance reset');
            }}
          >
            <RotateCcw /> Reset
          </button>
        </Field>
      </Section>
    </>
  );
}

/** Tiny schematic of the window for a given tab layout and address bar position. */
function MiniLayout({ tabLayout, address, sidebar = true, side = 'left' }: { tabLayout: Appearance['tabLayout']; address: Appearance['addressBarPosition']; sidebar?: boolean; side?: 'left' | 'right' }) {
  const vertical = tabLayout === 'left' || tabLayout === 'right' || tabLayout === 'icons';
  const sideIsRight = tabLayout === 'right' || (tabLayout !== 'left' && side === 'right');
  const showSidebar = vertical || (sidebar && address === 'sidebar');
  const bar = (key: string, extra = '') => <div key={key} className={`h-2 rounded-sm bg-[var(--ae-accent)] opacity-60 ${extra}`} />;
  const tabs = <div className="flex gap-1 px-1">{[0, 1, 2].map((i) => <div key={i} className={`h-2 flex-1 rounded-sm ${i === 0 ? 'bg-[var(--ae-accent)]' : 'bg-ae-border'}`} />)}</div>;
  return (
    <div className="h-16 rounded-md border border-ae-border bg-[var(--ae-surface-solid)] p-1 flex flex-col gap-1 overflow-hidden">
      {!vertical && tabLayout !== 'bottom' ? <div className={tabLayout === 'floating' ? 'mx-3' : ''}>{tabs}</div> : null}
      {address === 'top' ? bar('a', 'mx-1') : null}
      <div className={`flex-1 flex gap-1 ${sideIsRight ? 'flex-row-reverse' : ''}`}>
        {showSidebar ? (
          <div className={`${tabLayout === 'icons' ? 'w-2' : 'w-6'} rounded-sm bg-ae-raised flex flex-col gap-0.5 p-0.5`}>
            {address === 'sidebar' ? bar('s') : null}
            {vertical ? [0, 1, 2].map((i) => <div key={i} className={`h-1.5 rounded-sm ${i === 0 ? 'bg-[var(--ae-accent)]' : 'bg-ae-border'}`} />) : null}
          </div>
        ) : null}
        <div className="flex-1 rounded-sm bg-ae-raised" />
      </div>
      {address === 'bottom' ? bar('b', 'mx-1') : null}
      {tabLayout === 'bottom' ? tabs : null}
    </div>
  );
}

function Preview() {
  const settings = useCore((s) => s.settings) as Settings;
  const a = settings.appearance;
  return (
    <div className="xl:sticky xl:top-10 flex flex-col gap-3 max-w-sm">
      <div className="text-xs uppercase tracking-wide text-muted">Layout preview</div>
      <div className="scale-[1.6] origin-top-left w-[62.5%]">
        <MiniLayout tabLayout={a.tabLayout} address={a.addressBarPosition} sidebar={settings.layout.sidebarVisible} side={settings.layout.sidebarSide} />
      </div>
      <div className="mt-16 glass rim ae-card p-4 flex flex-col gap-3">
        <div className="text-sm font-medium">Live sample</div>
        <div className="flex gap-2">
          <button className="ae-btn primary">Primary</button>
          <button className="ae-btn subtle">Subtle</button>
        </div>
        <input className="ae-input" placeholder="Search or type a web address" readOnly />
        <div className="text-xs text-muted">Everything around this page updates as you change settings.</div>
      </div>
    </div>
  );
}

export default function Studio() {
  const settings = useCore((s) => s.settings);
  const [tab, setTab] = useState<TabId>('themes');
  if (!settings) return null;
  const views: Record<TabId, ReactNode> = {
    themes: <Themes />,
    style: <Style />,
    layout: <LayoutTab />,
    background: <Background />,
    library: <Library />,
  };
  return (
    <div className="max-w-7xl mx-auto px-8 py-10">
      <PageHeader title="Aether Studio" subtitle="Shape the browser around you. Changes apply instantly." icon={<Sparkles />} />
      <div className="flex gap-2 mb-6 flex-wrap">
        {TABS.map((t) => (
          <button key={t.id} className={`ae-btn ${tab === t.id ? 'primary' : 'subtle'}`} onClick={() => setTab(t.id)}>
            <t.icon /> {t.title}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-[1fr_300px] gap-8">
        <motion.div key={tab} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }} className="min-w-0">
          {views[tab]}
        </motion.div>
        <Preview />
      </div>
    </div>
  );
}
