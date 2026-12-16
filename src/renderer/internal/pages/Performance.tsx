import { Gauge } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ProcessMetric } from '@shared/types';
import { call } from '@common/api';
import { useCore } from '@common/store';
import { Field, Section, Select, Toggle } from '@common/ui';
import { PageHeader } from '../Shell';
import { formatBytes } from './Downloads';

export default function Performance() {
  const settings = useCore((s) => s.settings);
  const update = useCore((s) => s.updateSettings);
  const snapshot = useCore((s) => s.snapshot);
  const [metrics, setMetrics] = useState<ProcessMetric[]>([]);
  useEffect(() => {
    const load = () => void call('perf:metrics').then(setMetrics);
    load();
    const timer = setInterval(load, 2000);
    return () => clearInterval(timer);
  }, []);
  if (!settings) return null;
  const totalMem = metrics.reduce((s, m) => s + m.memoryKb, 0) * 1024;
  const totalCpu = metrics.reduce((s, m) => s + m.cpu, 0);
  const sleeping = snapshot?.tabs.filter((t) => t.sleeping).length ?? 0;
  const p = settings.performance;
  return (
    <div className="max-w-5xl mx-auto px-8 py-10">
      <PageHeader title="Performance" icon={<Gauge size={26} />} subtitle="Memory and CPU used by Aether, refreshed every 2 seconds." />
      <div className="grid grid-cols-3 gap-4 mb-5">
        {[
          ['Memory', formatBytes(totalMem)],
          ['CPU', `${totalCpu.toFixed(1)}%`],
          ['Sleeping tabs', `${sleeping} of ${snapshot?.tabs.length ?? 0}`],
        ].map(([label, value]) => (
          <div key={label} className="glass rim ae-card p-5">
            <div className="text-xs text-muted">{label}</div>
            <div className="text-2xl font-semibold mt-1 tabular-nums">{value}</div>
          </div>
        ))}
      </div>
      <Section title="Mode" description="Sleeping tabs free memory. Tabs playing audio, downloading, or with DevTools open never sleep.">
        <Field label="Performance mode" hint="Performance never puts tabs to sleep; Eco sleeps them after 10 minutes, Balanced after 30.">
          <Select
            value={p.mode}
            options={[
              { value: 'performance', label: 'Performance' },
              { value: 'balanced', label: 'Balanced' },
              { value: 'eco', label: 'Eco' },
            ]}
            onChange={(mode) => void update({ performance: { mode } })}
          />
        </Field>
        <Field label="Sleep tabs after" hint="Overrides the mode. Leave on Automatic to use the mode’s value.">
          <Select
            value={String(p.sleepAfterMinutes ?? 'auto')}
            options={[
              { value: 'auto', label: 'Automatic' },
              { value: '5', label: '5 minutes' },
              { value: '15', label: '15 minutes' },
              { value: '60', label: '1 hour' },
              { value: '240', label: '4 hours' },
              { value: '0', label: 'Never' },
            ]}
            onChange={(v) => void update({ performance: { sleepAfterMinutes: v === 'auto' ? null : Number(v) } })}
          />
        </Field>
        <Field label="Heavy visual effects" hint="Animated backgrounds and liquid glass distortion.">
          <Toggle checked={p.heavyEffects} onChange={(heavyEffects) => void update({ performance: { heavyEffects } })} />
        </Field>
        <Field label="Pause background animation when Aether is not focused">
          <Toggle checked={p.pauseBackgroundAnimations} onChange={(v) => void update({ performance: { pauseBackgroundAnimations: v } })} />
        </Field>
        <Field label="Hardware acceleration" hint="Takes effect after restarting Aether.">
          <Toggle checked={p.hardwareAcceleration} onChange={(v) => void update({ performance: { hardwareAcceleration: v } })} />
        </Field>
      </Section>
      <Section title="Processes">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="py-2 font-medium">Name</th>
              <th className="font-medium">Type</th>
              <th className="font-medium text-right">Memory</th>
              <th className="font-medium text-right">CPU</th>
              <th className="font-medium text-right">PID</th>
            </tr>
          </thead>
          <tbody>
            {[...metrics]
              .sort((a, b) => b.memoryKb - a.memoryKb)
              .map((m) => (
                <tr key={m.pid} className="border-t border-ae-border">
                  <td className="py-2 pr-3 max-w-[320px] truncate-1">{m.title}</td>
                  <td className="text-muted">{m.tabId ? 'Tab' : m.type}</td>
                  <td className="text-right tabular-nums">{formatBytes(m.memoryKb * 1024)}</td>
                  <td className="text-right tabular-nums">{m.cpu.toFixed(1)}%</td>
                  <td className="text-right tabular-nums text-muted">{m.pid}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </Section>
    </div>
  );
}
