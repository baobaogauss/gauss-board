import { createRoot } from 'react-dom/client';
import { LandingApp } from './LandingApp';
import './landing.css';

const el = document.getElementById('landing-root');
if (!el) {
  throw new Error('Root element #landing-root not found.');
}

createRoot(el).render(<LandingApp />);
