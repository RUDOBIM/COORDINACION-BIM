import './platform/webIfcPatch';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import PlatformApp from './platform/PlatformApp';
import './index.css';
import { ErrorBoundary } from './platform/ErrorBoundary';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <PlatformApp />
    </ErrorBoundary>
  </StrictMode>
);
