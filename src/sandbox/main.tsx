// Dev-only page (http://localhost:3000/sandbox.html): renders UI pieces without Tauri or a database.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { installTooltips } from '../components/common/tooltipLayer';
import HighlightSandbox from './HighlightSandbox';

installTooltips();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HighlightSandbox />
  </StrictMode>
);
