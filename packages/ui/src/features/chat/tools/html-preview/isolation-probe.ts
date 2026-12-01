/**
 * Verifies, once per window, that this webview enforces a preview's isolation
 * before any agent HTML mounts (todo #437). A hidden probe frame with the
 * preview's sandbox and policy tries a request, an image, a nested frame,
 * storage, cookies and the host's IPC, and reports what was stopped. Anything
 * short of every block, or no report at all, keeps previews off.
 */
import { PREVIEW_ALLOW, PREVIEW_SANDBOX, probeDocument } from './preview-document';

export interface ProbeReport {
  inlineScripts: boolean;
  fetched: boolean;
  storage: boolean;
  cookie: boolean;
  hostIpc: boolean;
  violations: readonly string[];
}

export type Isolation =
  /** `scripts`: whether the page's own inline scripts run here (the app's policy may stop them). */
  { readonly verified: true; readonly scripts: boolean } | { readonly verified: false; readonly reason: string };

const PROBE_TIMEOUT_MS = 4000;

/** What a report proves. Every block must be seen, the request refused and reported. */
export function judge(report: ProbeReport): Isolation {
  const seen = new Set(report.violations);
  const failures = [
    (report.fetched || !seen.has('connect-src')) && 'a network request went out',
    !seen.has('img-src') && 'an image load was not blocked',
    !seen.has('frame-src') && !seen.has('child-src') && 'a nested frame was not blocked',
    report.storage && 'the page could use storage',
    report.cookie && 'the page could set cookies',
    report.hostIpc && "the app's IPC was reachable",
  ].filter((failure): failure is string => typeof failure === 'string');
  return failures.length === 0
    ? { verified: true, scripts: report.inlineScripts }
    : { verified: false, reason: failures.join('; ') };
}

function isReport(data: unknown, nonce: string): data is ProbeReport & { nonce: string } {
  if (typeof data !== 'object' || data === null) return false;
  const value = data as Record<string, unknown>;
  return value['type'] === 'mf-html-preview-probe' && value['nonce'] === nonce && Array.isArray(value['violations']);
}

function randomNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Runs one probe. `target` is a harmless URL the probe tries to reach (the daemon's health check). */
export function runProbe(target: string, doc: Document = document): Promise<Isolation> {
  const nonce = randomNonce();
  const frame = doc.createElement('iframe');
  frame.setAttribute('sandbox', PREVIEW_SANDBOX);
  frame.setAttribute('allow', PREVIEW_ALLOW);
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = 'position:fixed;width:1px;height:1px;left:-10px;top:-10px;border:0;visibility:hidden';
  const scriptUrl = new URL('html-preview-probe.js', doc.baseURI).href;
  frame.srcdoc = probeDocument({ scriptUrl, nonce, target });
  const view = doc.defaultView ?? window;
  return new Promise<Isolation>((resolve) => {
    const finish = (result: Isolation) => {
      view.removeEventListener('message', onMessage);
      view.clearTimeout(timer);
      frame.remove();
      resolve(result);
    };
    const onMessage = (event: MessageEvent) => {
      // Only this probe's frame, and only its nonce: a preview cannot answer for it.
      if (event.source !== frame.contentWindow || !isReport(event.data, nonce)) return;
      finish(judge(event.data));
    };
    const timer = view.setTimeout(
      () => finish({ verified: false, reason: 'the probe did not report' }),
      PROBE_TIMEOUT_MS,
    );
    view.addEventListener('message', onMessage);
    doc.body.appendChild(frame);
  });
}

let verified: Promise<Isolation> | undefined;

/** The window's verdict. A pass is kept for the window's life; a failure is tried again next time. */
export function verifyIsolation(target: string): Promise<Isolation> {
  if (verified) return verified;
  const attempt = runProbe(target);
  verified = attempt;
  void attempt.then((result) => {
    if (!result.verified && verified === attempt) verified = undefined;
  });
  return attempt;
}
