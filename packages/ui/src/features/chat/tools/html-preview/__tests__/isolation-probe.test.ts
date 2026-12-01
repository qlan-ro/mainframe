// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { judge, runProbe, type ProbeReport } from '../isolation-probe';

const BLOCKED: ProbeReport = {
  inlineScripts: true,
  fetched: false,
  storage: false,
  cookie: false,
  hostIpc: false,
  violations: ['connect-src', 'img-src', 'frame-src'],
};
const STAYED = { navigated: false };

describe('judge', () => {
  it('passes only when every block was seen', () => {
    expect(judge(BLOCKED, STAYED)).toEqual({ verified: true, scripts: true });
    expect(judge({ ...BLOCKED, inlineScripts: false }, STAYED)).toEqual({ verified: true, scripts: false });
    expect(judge({ ...BLOCKED, violations: ['connect-src', 'img-src', 'child-src'] }, STAYED).verified).toBe(true);
  });

  it.each([
    ['a request went out', { fetched: true }],
    ['the request was never reported', { violations: ['img-src', 'frame-src'] }],
    ['an image loaded', { violations: ['connect-src', 'frame-src'] }],
    ['a nested frame loaded', { violations: ['connect-src', 'img-src'] }],
    ['storage worked', { storage: true }],
    ['cookies worked', { cookie: true }],
    ['the host IPC was there', { hostIpc: true }],
  ])('fails when %s', (_what, patch) => {
    expect(judge({ ...BLOCKED, ...patch }, STAYED).verified).toBe(false);
  });

  it('fails when the frame navigated itself', () => {
    expect(judge(BLOCKED, { navigated: true })).toEqual({
      verified: false,
      reason: 'the page could navigate its own frame',
    });
  });
});

describe('runProbe', () => {
  afterEach(() => vi.useRealTimers());

  function probeFrame(): HTMLIFrameElement {
    const frame = document.querySelector<HTMLIFrameElement>('iframe[sandbox]');
    if (!frame) throw new Error('no probe frame');
    return frame;
  }

  const nonceOf = (frame: HTMLIFrameElement) => /data-nonce="([0-9a-f]+)"/.exec(frame.srcdoc)?.[1];

  function post(data: object, source: Window | null) {
    window.dispatchEvent(new MessageEvent('message', { data, source }));
  }

  it('mounts a sandboxed probe and takes only its own frame’s report', async () => {
    const result = runProbe('http://127.0.0.1:31415/health');
    const frame = probeFrame();
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
    expect(frame.srcdoc).toContain('html-preview-probe.js');
    const nonce = nonceOf(frame);
    // Another window, or the right window with a wrong nonce, is ignored.
    post({ type: 'mf-html-preview-probe', nonce, ...BLOCKED }, window);
    post({ type: 'mf-html-preview-probe', nonce: 'forged', ...BLOCKED }, frame.contentWindow);
    post({ type: 'mf-html-preview-probe', nonce, ...BLOCKED, fetched: true }, frame.contentWindow);
    await expect(result).resolves.toEqual({ verified: false, reason: 'a network request went out' });
    expect(document.querySelector('iframe[sandbox]')).toBeNull();
  });

  it('fails when the frame loads a second document after reporting', async () => {
    vi.useFakeTimers();
    const result = runProbe('http://127.0.0.1:31415/health');
    const frame = probeFrame();
    frame.dispatchEvent(new Event('load')); // the probe document itself
    post({ type: 'mf-html-preview-probe', nonce: nonceOf(frame), ...BLOCKED }, frame.contentWindow);
    frame.dispatchEvent(new Event('load')); // the probe's self-navigation landed
    vi.advanceTimersByTime(1000);
    await expect(result).resolves.toEqual({ verified: false, reason: 'the page could navigate its own frame' });
  });

  it('passes when the frame stays on its document through the watch', async () => {
    vi.useFakeTimers();
    const result = runProbe('http://127.0.0.1:31415/health');
    const frame = probeFrame();
    frame.dispatchEvent(new Event('load'));
    post({ type: 'mf-html-preview-probe', nonce: nonceOf(frame), ...BLOCKED }, frame.contentWindow);
    vi.advanceTimersByTime(1000);
    await expect(result).resolves.toEqual({ verified: true, scripts: true });
  });

  it('fails closed when the probe never reports', async () => {
    vi.useFakeTimers();
    const result = runProbe('http://127.0.0.1:31415/health');
    vi.advanceTimersByTime(4000);
    await expect(result).resolves.toEqual({ verified: false, reason: 'the probe did not report' });
  });
});
