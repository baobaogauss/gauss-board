import './core/webBridge';
import { createRoot } from 'react-dom/client';
import 'katex/dist/katex.min.css';

import App from './App';
import { initAccountStore } from './core/accountStore';
import { initDesktopPreferences } from './core/i18n';
import { initLicenseStore } from './core/licenseStore';
import './styles.css';

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Root element #root not found.');
}

void Promise.all([
  initDesktopPreferences(),
  initLicenseStore(),
  initAccountStore(),
]).finally(() => {
  createRoot(rootElement).render(<App />);
});
