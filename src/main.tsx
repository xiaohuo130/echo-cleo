import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import AppShell from './app/AppShell';
import './styles/app.css';
import './styles/card.css';
import './styles/card-rarity.css';
import './styles/shell.css';
import './styles/hansho.css';
import './app/companion/style.css';

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('#root not found');

createRoot(rootEl).render(
  <StrictMode>
    <AppShell />
  </StrictMode>,
);
