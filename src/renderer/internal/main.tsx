/**
 * Entry for the aether:// pages. The page to show is the host name (aether://settings/ ->
 * settings). The error and JSON pages run without the browser bridge.
 */
import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import '@common/styles.css';
import { INTERNAL_PAGES, PANEL_PAGE, type InternalPage } from '@shared/url';
import { BridgeShell, PlainShell } from './Shell';

const host = location.hostname as InternalPage;
const page: InternalPage = (INTERNAL_PAGES as readonly string[]).includes(host) ? host : 'error';

const pages: Record<InternalPage, ReturnType<typeof lazy>> = {
  newtab: lazy(() => import('./pages/NewTab')),
  ai: lazy(() => import('./pages/Ai')),
  settings: lazy(() => import('./pages/Settings')),
  studio: lazy(() => import('./pages/Studio')),
  history: lazy(() => import('./pages/History')),
  bookmarks: lazy(() => import('./pages/Bookmarks')),
  downloads: lazy(() => import('./pages/Downloads')),
  about: lazy(() => import('./pages/About')),
  error: lazy(() => import('./pages/ErrorPage')),
  json: lazy(() => import('./pages/JsonViewer')),
  performance: lazy(() => import('./pages/Performance')),
  extensions: lazy(() => import('./pages/Extensions')),
  reader: lazy(() => import('./pages/Reader')),
};

const Page = pages[page];
const withoutBridge = page === 'error' || page === 'json';
// The extensions panel has its own view and its own small shell (see ExtPanel).
const ExtPanel = lazy(() => import('./pages/ExtPanel'));
const isPanel = location.hostname === PANEL_PAGE;

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    {isPanel ? (
      <Suspense fallback={null}>
        <ExtPanel />
      </Suspense>
    ) : withoutBridge ? (
      <PlainShell>
        <Suspense fallback={null}>
          <Page />
        </Suspense>
      </PlainShell>
    ) : (
      <BridgeShell page={page}>
        <Suspense fallback={null}>
          <Page />
        </Suspense>
      </BridgeShell>
    )}
  </StrictMode>,
);
