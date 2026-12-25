import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { DocumentLanguage } from './i18n/DocumentLanguage';
import App from './App';
import { lagonEnabled } from './app/lagon';
import { AppErrorBoundary } from './app/AppErrorBoundary';
import { FormViewport } from './app/FormViewport';
import { AppProviders } from './app/providers';
import './styles/index.css';
import './styles/nearby.css';
import './styles/form-viewport.css';
import './styles/lagon-preview.css';

if (lagonEnabled) document.documentElement.dataset.dotifyPreview = 'lagon';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <DocumentLanguage />
      <FormViewport />
      <AppProviders>
        <App />
      </AppProviders>
    </AppErrorBoundary>
  </StrictMode>
);
