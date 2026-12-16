import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import './ui/styles.css';
import { applyDeckStyle } from './ui/prefs';
import { applyBack, applyTheme } from './ui/look';
import { applyRealTable } from './ui/prefs';

applyDeckStyle();
applyTheme();
applyBack();
applyRealTable();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
