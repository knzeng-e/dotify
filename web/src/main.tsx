import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { lagonEnabled } from './app/lagon';
import { AppErrorBoundary } from './app/AppErrorBoundary';
import { FormViewport } from './app/FormViewport';
import { AppProviders } from './app/providers';
import './styles/index.css';
import './styles/nearby.css';
import './styles/form-viewport.css';

// Preview only. Opt in on initial load without persisting a preference.
if (lagonEnabled) {
  document.documentElement.dataset.dotifyPreview = 'lagon';
  void import('./styles/lagon-preview.css').catch(() => {
    delete document.documentElement.dataset.dotifyPreview;
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <FormViewport />
      <AppProviders>
        <App />
      </AppProviders>
    </AppErrorBoundary>
  </StrictMode>
);
