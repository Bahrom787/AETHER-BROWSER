/**
 * IPC router. Every request is checked before its handler runs:
 *  - the browser UI may call UI channels, only from its own main frame;
 *  - internal aether:// pages may call a smaller set, only from a top-level aether:// frame
 *    loaded in a tab (never from a website, never from a sub-frame);
 *  - the floating extensions panel may call its own small set, only from aether://extpanel
 *    loaded in the panel's view;
 *  - anything else is rejected.
 */
import { ipcMain, type IpcMainInvokeEvent, type WebContents } from 'electron';
import { INTERNAL_CHANNELS, PAGE_ONLY_CHANNELS, PANEL_CHANNELS, UI_CHANNELS, type InvokeChannel, type InvokeMap } from '@shared/ipc';
import { INTERNAL_PAGES, PANEL_PAGE } from '@shared/url';

export type SenderKind = 'ui' | 'internal' | 'panel';

export interface SenderInfo {
  kind: SenderKind;
  contents: WebContents;
  /** Internal page host (newtab, settings...) for internal senders. */
  page: string | null;
}

type Handler<C extends InvokeChannel> = (
  sender: SenderInfo,
  ...args: Parameters<InvokeMap[C]>
) => Awaited<ReturnType<InvokeMap[C]>> | Promise<Awaited<ReturnType<InvokeMap[C]>>>;

/** Pages that only display data from untrusted input (error details, JSON) get no channels at all. */
const PAGES_WITHOUT_BRIDGE = new Set(['error', 'json']);

export function classifySender(
  frameUrl: string,
  isMainFrame: boolean,
  isUi: boolean,
  isTab: boolean,
  isPanel = false,
): { kind: SenderKind; page: string | null } | null {
  if (!isMainFrame) return null;
  if (isUi) return { kind: 'ui', page: null };
  if (!isTab && !isPanel) return null;
  let url: URL;
  try {
    url = new URL(frameUrl);
  } catch {
    return null;
  }
  if (url.protocol !== 'aether:') return null;
  if (isPanel) return url.hostname === PANEL_PAGE ? { kind: 'panel', page: PANEL_PAGE } : null;
  if (!(INTERNAL_PAGES as readonly string[]).includes(url.hostname) || PAGES_WITHOUT_BRIDGE.has(url.hostname)) return null;
  return { kind: 'internal', page: url.hostname };
}

export function isChannelAllowed(kind: SenderKind, channel: InvokeChannel, page: string | null = null): boolean {
  if (kind === 'ui') return UI_CHANNELS.includes(channel);
  if (kind === 'panel') return PANEL_CHANNELS.includes(channel);
  if (!INTERNAL_CHANNELS.includes(channel)) return false;
  const only = PAGE_ONLY_CHANNELS[channel];
  return !only || (page !== null && only.includes(page));
}

export class IpcRouter {
  constructor(
    private readonly isUi: (contents: WebContents) => boolean,
    private readonly isTab: (contents: WebContents) => boolean,
    private readonly isPanel: (contents: WebContents) => boolean = () => false,
  ) {}

  private check(event: IpcMainInvokeEvent, channel: InvokeChannel): SenderInfo {
    const frame = event.senderFrame;
    if (!frame) throw new Error('Sender frame is gone');
    const isMainFrame = frame === event.sender.mainFrame;
    const result = classifySender(frame.url, isMainFrame, this.isUi(event.sender), this.isTab(event.sender), this.isPanel(event.sender));
    if (!result || !isChannelAllowed(result.kind, channel, result.page)) {
      throw new Error(`Blocked IPC call "${channel}"`);
    }
    return { kind: result.kind, page: result.page, contents: event.sender };
  }

  handle<C extends InvokeChannel>(channel: C, handler: Handler<C>): void {
    ipcMain.handle(`aether:${channel}`, async (event, ...args: unknown[]) => {
      const sender = this.check(event, channel);
      return handler(sender, ...(args as Parameters<InvokeMap[C]>));
    });
  }
}

// ---- small validators for untrusted arguments ----

export function str(value: unknown, max = 8192): string {
  if (typeof value !== 'string') throw new TypeError('Expected a string');
  if (value.length > max) throw new RangeError('String is too long');
  return value;
}

export function num(value: unknown, min = -Infinity, max = Infinity): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new TypeError('Expected a number');
  return Math.min(max, Math.max(min, value));
}

export function bool(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new TypeError('Expected a boolean');
  return value;
}

export function oneOf<T extends string>(value: unknown, options: readonly T[]): T {
  if (typeof value !== 'string' || !options.includes(value as T)) throw new TypeError('Unexpected value');
  return value as T;
}

export function strArray(value: unknown, maxItems = 100, maxLen = 256): string[] {
  if (!Array.isArray(value) || value.length > maxItems) throw new TypeError('Expected a list');
  return value.map((v) => str(v, maxLen));
}
