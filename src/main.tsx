import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import './index.css';
// Side-effect import: registers every installed pack's formula functions and
// section/label data (src/function-packs/index.ts). Without this, nothing in
// the live app ever calls registerPack/registerPackData, and every pack
// label falls back to its raw key — the gap that let "PROJECT" render
// instead of "Пројекат" and "action.dataOverview" render as literal text.
import './function-packs';
import App from './App';

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
