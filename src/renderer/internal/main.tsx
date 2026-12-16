/**
 * Entry for the aether:// pages. The page to show is the host name (aether://settings/ ->
 * settings). The error and JSON pages run without the browser bridge.
 */
import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import '@common/styles.css';
import { INTERNAL_PAGES, type InternalPage } from '@shared/url';
import { BridgeShell, PlainShell } from './Shell';

const host = location.hostname as InternalPage;
const page: InternalPage = (INTERNAL_PAGES as readonly string[]).includes(host) ? host : 'error';

const pages: Record<InternalPage, ReturnType<typeof lazy>> = {
  newtab: lazy(() => import('./pages/NewTab')),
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
};

const Page = pages[page];
const withoutBridge = page === 'error' || page === 'json';

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    {withoutBridge ? (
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
