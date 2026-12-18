import { createRoot } from 'react-dom/client';
import { offlineSupported, swUnseal } from '../seal/worker-client';
import { App } from './App';
import { CaptureTest } from './CaptureTest';
import { SpeechTest } from './SpeechTest';
import './styles.css';

// Nothing private is in play on a fresh load, so lift a seal left by an earlier
// session. Otherwise the cached copy of the app would never be updated.
if (offlineSupported() && navigator.serviceWorker.controller) void swUnseal().catch(() => {});

const query = new URLSearchParams(location.search);
createRoot(document.getElementById('root')!).render(
  query.has('speechtest') ? <SpeechTest /> : query.has('capturetest') ? <CaptureTest /> : <App />,
);
