import type { ReactNode } from 'react';
import { useId, useState } from 'react';

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label?: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} className="ae-toggle" onClick={() => onChange(!checked)} />
  );
}

export function Slider({
  value,
  min,
  max,
  step = 1,
  onChange,
  format,
  label,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  format?: (value: number) => string;
  label?: string;
}) {
  return (
    <div className="flex items-center gap-3 w-full">
      <input
        type="range"
        className="ae-range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className="text-xs text-muted w-12 text-right tabular-nums">{format ? format(value) : value}</span>
    </div>
  );
}

export function Select<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  label?: string;
}) {
  return (
    <select className="ae-input" aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Field({ label, hint, children, wide }: { label: string; hint?: string; children: ReactNode; wide?: boolean }) {
  const id = useId();
  return (
    <div className={`flex ${wide ? 'flex-col items-stretch gap-2' : 'items-center justify-between gap-6'} py-3 border-b border-ae-border last:border-0`}>
      <div id={id} className="min-w-0">
        <div className="text-[13px] font-medium">{label}</div>
        {hint ? <div className="text-xs text-muted mt-0.5">{hint}</div> : null}
      </div>
      <div aria-labelledby={id} className={wide ? '' : 'flex-none flex items-center gap-2 min-w-[180px] justify-end'}>
        {children}
      </div>
    </div>
  );
}

export function Section({ title, description, children, actions }: { title: string; description?: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="glass rim ae-card p-5 mb-5">
      <div className="flex items-start justify-between gap-4 mb-2">
        <div>
          <h2 className="text-[15px] font-semibold">{title}</h2>
          {description ? <p className="text-xs text-muted mt-1">{description}</p> : null}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function ColorInput({ value, onChange, label }: { value: string; onChange: (value: string) => void; label?: string }) {
  const hex = /^#[0-9a-f]{6}$/i.test(value) ? value : '#7c9cff';
  return (
    <label className="flex items-center gap-2">
      <input type="color" aria-label={label} value={hex} onChange={(e) => onChange(e.target.value)} className="w-8 h-8 rounded-md border border-ae-border bg-transparent p-0" />
      <span className="text-xs text-muted tabular-nums">{hex}</span>
    </label>
  );
}

export function Favicon({ url, size = 16 }: { url: string | null; size?: number }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (!url || failed === url) {
    return <span className="inline-block rounded-[4px] flex-none" style={{ width: size, height: size, background: 'var(--ae-raised)' }} />;
  }
  return <img src={url} alt="" width={size} height={size} className="flex-none rounded-[3px]" draggable={false} onError={() => setFailed(url)} />;
}

export function Empty({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-16 gap-2 text-muted">
      {icon}
      <div className="text-sm font-medium text-ae-text">{title}</div>
      {children ? <div className="text-xs max-w-sm">{children}</div> : null}
    </div>
  );
}
