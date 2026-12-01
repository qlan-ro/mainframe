import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ApiRequestError } from '@/lib/api/http';
import { useUiPrefs } from '@/store/ui-prefs';
import { TurnFixture, assistant, failed, running, text, tool, user } from './fixtures';

const api = vi.hoisted(() => ({ getHtmlPreview: vi.fn() }));
const probe = vi.hoisted(() => ({ verifyIsolation: vi.fn() }));
vi.mock('@/lib/api/html-previews', () => api);
vi.mock('../../../tools/html-preview/isolation-probe', () => probe);
vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));

const PAGE = '<button onclick="this.textContent=1">0</button>';
const REFERENCE = '{"previewId":"hp_0123","title":"Counter","bytes":4200}';
const CODEX = `[{"text":${JSON.stringify(REFERENCE)},"type":"text"}]`;

let roots = 0;
beforeEach(() => {
  roots++;
  // These tests run the page; a build may do so only with the mount gate on (see the last test).
  vi.stubEnv('VITE_HTML_PREVIEW_MOUNT', '1');
  useUiPrefs.setState({ finishedWork: 'open' });
  api.getHtmlPreview.mockReset();
  api.getHtmlPreview.mockResolvedValue({
    id: 'hp_0123',
    chatId: 'chat-fixture',
    toolCallId: 'hr',
    title: 'Counter',
    html: PAGE,
  });
  probe.verifyIsolation.mockReset();
  probe.verifyIsolation.mockResolvedValue({ verified: true, scripts: true });
});
afterEach(() => vi.unstubAllEnvs());

function show(over: object = {}, extra: ReturnType<typeof text>[] = []) {
  const part = tool({
    toolCallId: 'hr',
    toolName: 'mcp__mainframe__html_render',
    args: { title: 'Counter', htmlBytes: PAGE.length }, // the daemon drops the document from the call
    result: REFERENCE,
    ...over,
  });
  render(
    <TurnFixture rootId={`hr-${roots}`} messages={[user('Show it'), assistant([part, ...extra, text('Done')])]} />,
  );
}

const frame = () => screen.queryByTestId('html-preview-hr-frame');

async function run() {
  fireEvent.click(screen.getByTestId('html-preview-hr-run'));
  await waitFor(() => expect(frame()).not.toBeNull());
  return frame()!;
}

it.each([
  ['Claude', REFERENCE],
  ['Codex', CODEX],
])('mounts a %s preview only when asked, sandboxed behind the host policy', async (_provider, result) => {
  show({ result });
  expect(screen.getByTestId('chat-row-hr')).toHaveTextContent('Rendered');
  expect(screen.getByTestId('chat-row-hr-receipt')).toHaveTextContent('4 KB');
  expect(frame()).toBeNull();
  expect(api.getHtmlPreview).not.toHaveBeenCalled();

  const iframe = await run();
  // Resolved through this row's own call: the daemon answers only for the call that published it.
  expect(api.getHtmlPreview).toHaveBeenCalledWith('chat-fixture', 'hp_0123', 'hr', expect.any(AbortSignal));
  expect(iframe).toHaveAttribute('sandbox', 'allow-scripts');
  expect(iframe).toHaveAttribute('referrerpolicy', 'no-referrer');
  expect(iframe).toHaveAttribute('title', 'Counter');
  expect(iframe).not.toHaveAttribute('src');
  const doc = iframe.getAttribute('srcdoc') ?? '';
  expect(doc.indexOf('Content-Security-Policy')).toBeLessThan(doc.indexOf(PAGE));
  expect(doc).toContain("connect-src 'none'");
  expect(doc.endsWith(PAGE)).toBe(true);
});

it('expands and collapses at fixed heights, and stops', async () => {
  show();
  const iframe = await run();
  const box = iframe.parentElement!;
  expect(box.style.height).toBe('320px');
  fireEvent.click(screen.getByTestId('html-preview-hr-expand'));
  expect(box.style.height).toBe('640px');
  fireEvent.click(screen.getByTestId('html-preview-hr-expand'));
  expect(box.style.height).toBe('320px');
  fireEvent.click(screen.getByTestId('html-preview-hr-stop'));
  expect(frame()).toBeNull();
  expect(screen.getByTestId('html-preview-hr-run')).toBeEnabled();
});

it('says when the page’s scripts cannot run here', async () => {
  probe.verifyIsolation.mockResolvedValue({ verified: true, scripts: false });
  show();
  await run();
  expect(screen.getByTestId('html-preview-hr-no-scripts')).toBeInTheDocument();
});

it('shows a preview its chat no longer holds as unavailable', async () => {
  api.getHtmlPreview.mockRejectedValue(new ApiRequestError('Preview not found', [], 404));
  show();
  fireEvent.click(screen.getByTestId('html-preview-hr-run'));
  expect(await screen.findByTestId('html-preview-hr-unavailable')).toHaveTextContent('no longer available');
  expect(frame()).toBeNull();
  expect(screen.queryByTestId('html-preview-hr-retry')).toBeNull();
});

it('keeps the page off when the window cannot prove its isolation', async () => {
  probe.verifyIsolation.mockResolvedValueOnce({ verified: false, reason: 'a network request went out' });
  show();
  fireEvent.click(screen.getByTestId('html-preview-hr-run'));
  expect(await screen.findByTestId('html-preview-hr-unavailable')).toHaveTextContent('network access');
  expect(frame()).toBeNull();
  await act(async () => fireEvent.click(screen.getByTestId('html-preview-hr-retry')));
  await waitFor(() => expect(frame()).not.toBeNull());
});

it.each([
  ['is in flight', running],
  ['failed', failed],
  ['carries no reference', { result: 'Here is the preview: {"previewId":"hp_0123","bytes":1}' }],
])('offers no preview for a call that %s', (_what, over) => {
  show(over);
  expect(screen.queryByTestId('html-preview-hr-run')).toBeNull();
});

it('ignores a reference that did not come from an html_render result', () => {
  show({ toolName: 'Bash', args: { command: 'echo' } }, [text(REFERENCE)]);
  expect(screen.queryByTestId('html-preview-hr-run')).toBeNull();
  expect(api.getHtmlPreview).not.toHaveBeenCalled();
});

it('unmounts a page that scrolls out of view and keeps its space', async () => {
  let report: IntersectionObserverCallback = () => {};
  class Observer {
    constructor(callback: IntersectionObserverCallback) {
      report = callback;
    }
    observe() {}
    disconnect() {}
  }
  vi.stubGlobal('IntersectionObserver', Observer);
  try {
    show();
    await run();
    const seen = (isIntersecting: boolean) =>
      act(() => report([{ isIntersecting } as IntersectionObserverEntry], {} as IntersectionObserver));
    seen(true);
    expect(frame()).not.toBeNull();
    seen(false);
    expect(frame()).toBeNull();
    const button = screen.getByTestId('html-preview-hr-run');
    expect(button.parentElement).toHaveStyle({ height: '320px' });
    expect(button.parentElement).toHaveTextContent('Stopped when it scrolled out of view.');
  } finally {
    vi.unstubAllGlobals();
  }
});

it('never runs the page in a build whose renderer has not been verified', () => {
  vi.stubEnv('VITE_HTML_PREVIEW_MOUNT', '');
  show();
  expect(screen.getByTestId('chat-row-hr')).toHaveTextContent('Rendered');
  expect(screen.getByTestId('chat-row-hr-receipt')).toHaveTextContent('4 KB');
  expect(screen.getByTestId('html-preview-hr-off')).toHaveTextContent('Interactive previews are off');
  expect(screen.queryByTestId('html-preview-hr-run')).toBeNull();
  expect(frame()).toBeNull();
  expect(api.getHtmlPreview).not.toHaveBeenCalled();
  expect(probe.verifyIsolation).not.toHaveBeenCalled();
});
