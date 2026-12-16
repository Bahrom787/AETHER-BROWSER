import { webContents, type WebContents } from 'electron';
import type { EventChannel, EventMap } from '@shared/ipc';
import { INTERNAL_EVENTS } from '@shared/ipc';

/** Sends typed events to the browser UI and, for a few events, to open internal pages. */
export class Broadcaster {
  private ui: WebContents | null = null;

  setUi(contents: WebContents): void {
    this.ui = contents;
  }

  toUi<E extends EventChannel>(event: E, payload: EventMap[E]): void {
    if (this.ui && !this.ui.isDestroyed()) this.ui.send(`aether-event:${event}`, payload);
  }

  toInternalPages<E extends EventChannel>(event: E, payload: EventMap[E]): void {
    if (!INTERNAL_EVENTS.includes(event)) return;
    for (const contents of webContents.getAllWebContents()) {
      if (contents === this.ui || contents.isDestroyed()) continue;
      if (contents.getURL().startsWith('aether://')) contents.send(`aether-event:${event}`, payload);
    }
  }

  toAll<E extends EventChannel>(event: E, payload: EventMap[E]): void {
    this.toUi(event, payload);
    this.toInternalPages(event, payload);
  }
}
