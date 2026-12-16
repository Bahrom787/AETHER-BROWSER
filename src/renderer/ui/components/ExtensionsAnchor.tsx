/**
 * Marks where the floating extensions panel sits over the page.
 *
 * The panel itself is a native view owned by the main process (HTML in this window cannot draw
 * above the page views), so this invisible box only measures the spot in the top right corner of
 * the page area and sends it to the main process. Opening the panel does not move focus away
 * from the page and does not leave any fullscreen mode.
 */
import { useEffect, useRef } from 'react';
import { call } from '@common/api';
import { useUi } from '../store';

const WIDTH = 380;
const MAX_HEIGHT = 560;
const MARGIN = 8;

export function ExtensionsAnchor({ hidden }: { hidden: boolean }) {
  const open = useUi((s) => s.extensionsOpen);
  const ref = useRef<HTMLDivElement | null>(null);
  const shown = open && !hidden;

  useEffect(() => {
    if (!shown) {
      void call('ext:panel', null);
      return;
    }
    const el = ref.current;
    if (!el) return;
    let frame = 0;
    let last = '';
    const send = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect();
        if (r.width < 40 || r.height < 40) return;
        const rect = { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) };
        const key = JSON.stringify(rect);
        if (key === last) return;
        last = key;
        void call('ext:panel', rect);
      });
    };
    send();
    const observer = new ResizeObserver(send);
    observer.observe(el);
    if (el.parentElement) observer.observe(el.parentElement);
    window.addEventListener('resize', send);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', send);
    };
  }, [shown]);

  // Hide the panel when the window goes away (reload of the UI, quit).
  useEffect(() => () => void call('ext:panel', null), []);

  if (!shown) return null;
  return (
    <div
      ref={ref}
      aria-hidden
      data-testid="extensions-anchor"
      className="absolute pointer-events-none"
      style={{ top: MARGIN, right: MARGIN, width: `min(${WIDTH}px, calc(100% - ${MARGIN * 2}px))`, height: `min(${MAX_HEIGHT}px, calc(100% - ${MARGIN * 2}px))` }}
    />
  );
}
