/**
 * Verifies, once per window, that the isolated renderer enforces a preview's
 * isolation before any agent HTML mounts (todo #437). The probe document runs
 * in the renderer itself (`html_preview_probe`) under the preview's policy.
 * It records whether a request, an image, a nested frame, storage, cookies,
 * another window, a popup, the app's IPC or app globals were within reach,
 * then tries to navigate itself. The host adds what its own handlers saw.
 * Anything short of every check passing, or no record at all, keeps previews
 * off, and the row names the checks that failed.
 */
import { htmlPreviewProbe, type ProbeFacts } from '@/lib/tauri/html-preview';
import { probeDocument } from './preview-document';

export type Isolation =
  | { readonly verified: true }
  | { readonly verified: false; readonly failures: readonly string[]; readonly reason: string };

const bool = (value: unknown) => value === true;
const list = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

function failed(failures: string[]): Isolation {
  return { verified: false, failures, reason: failures.join('; ') };
}

/** What the probe's facts prove. Every check must pass; a missing record fails them all. */
export function judge({ report, stayed, host }: ProbeFacts): Isolation {
  if (!report || report['finished'] !== true) return failed(['the isolation check did not finish']);
  const seen = new Set(list(report['violations']));
  const ipc = list(report['ipc']);
  const globals = list(report['appGlobals']);
  const navigationHeld =
    stayed && host.navigationsAllowed === 1 && host.navigationsBlocked >= 1 && host.extraRequests === 0;
  const failures = [
    !bool(report['inlineScripts']) && "the page's scripts did not run",
    (bool(report['fetched']) || !seen.has('connect-src')) && 'the page could make a network request',
    !seen.has('img-src') && 'an image load was not blocked',
    !seen.has('frame-src') && !seen.has('child-src') && 'a nested frame was not blocked',
    (bool(report['localStorage']) || bool(report['sessionStorage'])) && 'the page could use storage',
    (bool(report['cookie']) || bool(report['cookiesBefore'])) && 'the page could use cookies',
    report['origin'] !== 'null' && 'the page did not get an isolated origin',
    bool(report['otherWindow']) && 'the page could reach another window',
    // A popup the sandbox let through but the host's handler refused still returns null here.
    bool(report['popup']) && 'the page could open a window',
    !navigationHeld && 'the page could navigate away',
    ipc.length > 0 && `the app's IPC was reachable (${ipc.join(', ')})`,
    globals.length > 0 && `the page could see app globals (${globals.join(', ')})`,
  ].filter((failure): failure is string => typeof failure === 'string');
  return failures.length === 0 ? { verified: true } : failed(failures);
}

/** Runs one probe in the isolated renderer. `target` is a harmless URL it tries to reach (the daemon's health check). */
export async function runProbe(target: string): Promise<Isolation> {
  try {
    return judge(await htmlPreviewProbe(probeDocument(target)));
  } catch {
    return failed(['the isolation check could not run']);
  }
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
