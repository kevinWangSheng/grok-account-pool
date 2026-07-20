import { createRoot } from 'react-dom/client';
import { StrictMode } from 'react';
import '../tw.css';
import { SpikePage } from './SpikePage';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SpikePage />
  </StrictMode>,
);
