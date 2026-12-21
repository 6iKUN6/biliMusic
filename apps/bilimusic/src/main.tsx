import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { TooltipProvider } from '@bili-music/ui';
import './styles/index.css';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { biliApi } from './lib/tauri';

// Capture uncaught frontend exceptions into local diagnostics.log (zero external telemetry)
window.addEventListener('error', (event) => {
  const msg = `${event.message} (${event.filename}:${event.lineno}:${event.colno})`;
  void biliApi.appendDiagnosticLog('ERROR', 'window-error', msg).catch(() => {});
});

window.addEventListener('unhandledrejection', (event) => {
  const reason =
    event.reason instanceof Error
      ? `${event.reason.name}: ${event.reason.message}\n${event.reason.stack ?? ''}`
      : String(event.reason);
  void biliApi.appendDiagnosticLog('ERROR', 'unhandled-rejection', reason).catch(() => {});
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <TooltipProvider>
        <App />
      </TooltipProvider>
    </ErrorBoundary>
  </StrictMode>,
);
