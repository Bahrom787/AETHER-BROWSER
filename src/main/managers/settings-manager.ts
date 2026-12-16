import { EventEmitter } from 'node:events';
import {
  applySettingsPatch,
  defaultSettings,
  parseSettingsLenient,
  settingsSchema,
  type Settings,
  type SettingsPatch,
} from '@shared/settings';
import type { AppDatabase } from '../db/database';

const KEY = 'settings';

export class SettingsManager extends EventEmitter<{ change: [Settings, Settings] }> {
  private current: Settings;

  constructor(private readonly db: AppDatabase) {
    super();
    this.current = parseSettingsLenient(db.getJson(KEY) ?? {});
  }

  get(): Settings {
    return this.current;
  }

  update(patch: SettingsPatch): Settings {
    const next = applySettingsPatch(this.current, patch);
    return this.commit(next);
  }

  /** Replaces a whole section (used for arrays such as widgets, where merging makes no sense). */
  replaceSection<K extends keyof Settings>(key: K, value: Settings[K]): Settings {
    const next = settingsSchema.parse({ ...this.current, [key]: value });
    return this.commit(next);
  }

  reset(section?: keyof Settings): Settings {
    const defaults = defaultSettings();
    const next = section ? { ...this.current, [section]: defaults[section] } : defaults;
    return this.commit(settingsSchema.parse(next));
  }

  private commit(next: Settings): Settings {
    const previous = this.current;
    this.current = next;
    this.db.setJson(KEY, next);
    this.emit('change', next, previous);
    return next;
  }
}
