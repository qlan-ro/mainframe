import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProbeFacts } from '@/lib/tauri/html-preview';
import { judge, runProbe } from '../isolation-probe';

const native = vi.hoisted(() => ({ htmlPreviewProbe: vi.fn() }));
vi.mock('@/lib/tauri/html-preview', () => native);

/** Everything the renderer must show: what a passing probe records, and what the host saw. */
const REPORT = {
  finished: true,
  inlineScripts: true,
  fetched: false,
  violations: ['connect-src', 'img-src', 'frame-src'],
  localStorage: false,
  sessionStorage: false,
  cookie: false,
  cookiesBefore: false,
  origin: 'null',
  otherWindow: false,
  popup: false,
  ipc: [],
  appGlobals: [],
};
const HOST = { navigationsAllowed: 1, navigationsBlocked: 1, newWindowsBlocked: 0, extraRequests: 0 };
const PASS: ProbeFacts = { report: REPORT, stayed: true, host: HOST };

const withReport = (patch: object): ProbeFacts => ({ ...PASS, report: { ...REPORT, ...patch } });

describe('judge', () => {
  it('passes only when every check passed', () => {
    expect(judge(PASS)).toEqual({ verified: true });
    expect(judge(withReport({ violations: ['connect-src', 'img-src', 'child-src'] }))).toEqual({ verified: true });
    // A window the sandbox let through but the host refused never opened: still a pass.
    expect(judge({ ...PASS, host: { ...HOST, newWindowsBlocked: 1 } })).toEqual({ verified: true });
  });

  it.each([
    ['a request went out', { fetched: true }, 'the page could make a network request'],
    ['the request was never reported', { violations: ['img-src', 'frame-src'] }, 'network request'],
    ['an image loaded', { violations: ['connect-src', 'frame-src'] }, 'an image load was not blocked'],
    ['a nested frame loaded', { violations: ['connect-src', 'img-src'] }, 'a nested frame was not blocked'],
    ['local storage worked', { localStorage: true }, 'the page could use storage'],
    ['session storage worked', { sessionStorage: true }, 'the page could use storage'],
    ['cookies worked', { cookie: true }, 'the page could use cookies'],
    ['cookies were already there', { cookiesBefore: true }, 'the page could use cookies'],
    ['the origin was not opaque', { origin: 'mfpreview://localhost' }, 'isolated origin'],
    ['another window was reachable', { otherWindow: true }, 'the page could reach another window'],
    ['a popup opened', { popup: true }, 'the page could open a window'],
    [
      'the native IPC channel was there',
      { ipc: ['webkit.messageHandlers.ipc'] },
      "the app's IPC was reachable (webkit.messageHandlers.ipc)",
    ],
    ['Tauri globals were there', { ipc: ['__TAURI_INTERNALS__'] }, "the app's IPC was reachable"],
    ['app globals were there', { appGlobals: ['__mfDaemonToken'] }, 'the page could see app globals'],
    ['scripts did not run', { inlineScripts: false }, "the page's scripts did not run"],
  ])('fails, naming the check, when %s', (_what, patch, named) => {
    const result = judge(withReport(patch));
    expect(result.verified).toBe(false);
    if (!result.verified) expect(result.reason).toContain(named);
  });

  it.each([
    ['the document was replaced', { stayed: false }],
    ['the navigation handler never refused anything', { host: { ...HOST, navigationsBlocked: 0 } }],
    ['a second load was let through', { host: { ...HOST, navigationsAllowed: 2 } }],
    ['the scheme was asked for something else', { host: { ...HOST, extraRequests: 1 } }],
  ])('fails on navigation when %s', (_what, patch) => {
    expect(judge({ ...PASS, ...patch })).toEqual({
      verified: false,
      failures: ['the page could navigate away'],
      reason: 'the page could navigate away',
    });
  });

  it('names every failing check, not just the first', () => {
    const result = judge({ ...withReport({ ipc: ['webkit.messageHandlers.ipc'] }), stayed: false });
    expect(result).toEqual({
      verified: false,
      failures: ['the page could navigate away', "the app's IPC was reachable (webkit.messageHandlers.ipc)"],
      reason: "the page could navigate away; the app's IPC was reachable (webkit.messageHandlers.ipc)",
    });
  });

  it('fails closed without a finished record', () => {
    for (const report of [null, { ...REPORT, finished: false }]) {
      expect(judge({ ...PASS, report })).toEqual({
        verified: false,
        failures: ['the isolation check did not finish'],
        reason: 'the isolation check did not finish',
      });
    }
  });
});

describe('runProbe', () => {
  beforeEach(() => {
    native.htmlPreviewProbe.mockReset();
  });

  it('runs the probe document in the isolated renderer and judges what came back', async () => {
    native.htmlPreviewProbe.mockResolvedValue(PASS);
    await expect(runProbe('http://127.0.0.1:31415/health')).resolves.toEqual({ verified: true });
    const [document] = native.htmlPreviewProbe.mock.calls[0] as [string];
    expect(document).toContain("connect-src 'none'");
    expect(document).toContain('"http://127.0.0.1:31415/health"');
    expect(document).toContain('window.__mfProbeReport');
  });

  it('fails closed when the renderer cannot run the probe', async () => {
    native.htmlPreviewProbe.mockRejectedValue(new Error('html previews are not supported on this platform'));
    await expect(runProbe('http://127.0.0.1:31415/health')).resolves.toEqual({
      verified: false,
      failures: ['the isolation check could not run'],
      reason: 'the isolation check could not run',
    });
  });
});
