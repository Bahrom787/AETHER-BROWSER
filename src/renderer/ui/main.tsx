import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@common/styles.css';
import { startCoreSync } from '@common/store';
import { startUiSync } from './store';
import { App } from './App';

startCoreSync();
startUiSync();

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
