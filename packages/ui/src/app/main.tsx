import '../styles/app.css';
import { consumeBootTail } from '../lib/daemon/boot-preflight';
import { mountEarlyBootTranscript } from './early-boot/early-transcript';

const EARLY_TAIL_TIMEOUT_MS = 120;

let fullStarted = false;
function startFullApp(): void {
  if (fullStarted) return;
  fullStarted = true;
  void import('./boot-app');
}

const tailPromise = consumeBootTail();
if (!tailPromise) {
  startFullApp();
} else {
  let settled = false;
  const fallback = setTimeout(() => {
    if (settled) return;
    settled = true;
    startFullApp();
  }, EARLY_TAIL_TIMEOUT_MS);

  void tailPromise.then((data) => {
    if (settled) return;
    settled = true;
    clearTimeout(fallback);
    if (data && mountEarlyBootTranscript(data)) {
      // Wait for two animation frames so WebKit composites & reports LCP for the early transcript
      // before parsing the full app chunk on the main thread.
      requestAnimationFrame(() => requestAnimationFrame(startFullApp));
    } else {
      startFullApp();
    }
  });
}
