import './platform/webIfcPatch';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import PlatformApp from './platform/PlatformApp';
import './index.css';
import { ErrorBoundary } from './platform/ErrorBoundary';
import { installImageRetry } from './platform/imageRetry';

installImageRetry();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <PlatformApp />
    </ErrorBoundary>
  </StrictMode>
);

// En cualquier visor 3D (canvas), el botón de la rueda hace paneo: sin el desplazamiento automático del navegador.
const noAutoScroll = (e: MouseEvent) => {
  if (e.button === 1 && e.target instanceof HTMLCanvasElement) e.preventDefault();
};
window.addEventListener('mousedown', noAutoScroll, true);
window.addEventListener('auxclick', noAutoScroll, true);
