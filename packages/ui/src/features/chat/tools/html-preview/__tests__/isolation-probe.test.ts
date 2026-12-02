import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readVerdict, runProbe } from '../isolation-probe';

const native = vi.hoisted(() => ({ htmlPreviewProbe: vi.fn() }));
vi.mock('@/lib/tauri/html-preview', () => native);

const NO_VERDICT = {
  verified: false,
  failures: ['the isolation check gave no verdict'],
  reason: 'the isolation check gave no verdict',
};

// The host judges the probe's record (`verdict_tests.rs` covers each check); this side reads the verdict.
describe('readVerdict', () => {
  it('passes on a pass with no failures', () => {
    expect(readVerdict({ verified: true, failures: [] })).toEqual({ verified: true });
  });

  it('names every check the host says failed', () => {
    const failures = ['the page could navigate away', "the app's IPC was reachable (webkit.messageHandlers.ipc)"];
    expect(readVerdict({ verified: false, failures })).toEqual({
      verified: false,
      failures,
      reason: "the page could navigate away; the app's IPC was reachable (webkit.messageHandlers.ipc)",
    });
  });

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['a bare true', true],
    ['the old probe facts', { report: { finished: true }, stayed: true, host: {} }],
    ['a pass without its failures', { verified: true }],
    ['a pass that still lists failures', { verified: true, failures: ['the page could use storage'] }],
    ['a truthy string', { verified: 'true', failures: [] }],
    ['a refusal that names nothing', { verified: false, failures: [] }],
    ['failures that are not strings', { verified: false, failures: [1] }],
    ['failures that are not a list', { verified: true, failures: 'none' }],
  ])('fails closed on %s', (_what, value) => {
    expect(readVerdict(value)).toEqual(NO_VERDICT);
  });
});

describe('runProbe', () => {
  beforeEach(() => {
    native.htmlPreviewProbe.mockReset();
  });

  it('runs the probe document in the isolated renderer and reads the verdict that came back', async () => {
    native.htmlPreviewProbe.mockResolvedValue({ verified: true, failures: [] });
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
