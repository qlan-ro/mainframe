import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ApiRequestError } from '@/lib/api/http';
import { useUiPrefs } from '@/store/ui-prefs';
import { TurnFixture, assistant, failed, running, text, tool, user } from './fixtures';

const api = vi.hoisted(() => ({ getHtmlPreview: vi.fn() }));
const probe = vi.hoisted(() => ({ verifyIsolation: vi.fn(), forgetIsolation: vi.fn() }));
const native = vi.hoisted(() => ({
  htmlPreviewSupported: vi.fn(),
  htmlPreviewOpen: vi.fn(),
  htmlPreviewPlace: vi.fn(),
  htmlPreviewClose: vi.fn(),
}));
vi.mock('@/lib/api/html-previews', () => api);
vi.mock('../../../tools/html-preview/isolation-probe', () => probe);
vi.mock('@/lib/tauri/html-preview', () => native);
vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));

const PAGE = '<button onclick="this.textContent=1">0</button>';
const REFERENCE = '{"previewId":"hp_0123","title":"Counter","bytes":4200}';
const CODEX = `[{"text":${JSON.stringify(REFERENCE)},"type":"text"}]`;

/** An observer entry: the slot shows (`true`), is off screen (`false`), or touches the edge with no area (`'edge'`). */
function entry(shown: boolean | 'edge'): IntersectionObserverEntry {
  const intersectionRect = { width: shown === false ? 0 : 400, height: shown === true ? 320 : 0 };
  return { isIntersecting: shown !== false, intersectionRect } as IntersectionObserverEntry;
}

/** Whether a slot is on screen when the observer first reports it. */
let onScreen: boolean | 'edge' = true;
class OnScreenObserver {
  constructor(private readonly callback: IntersectionObserverCallback) {}
  observe() {
    this.callback([entry(onScreen)], this as unknown as IntersectionObserver);
  }
  disconnect() {}
}

/** Lays out the running page's slot (jsdom lays out nothing): 400 x 320 inside a 1 px border, well inside the window. */
function layOutSlot() {
  const isSlot = (node: Element) => node.getAttribute('data-testid') === 'html-preview-hr-frame';
  const box = { left: 20, top: 100, width: 402, height: 322, right: 422, bottom: 422, x: 20, y: 100 } as DOMRect;
  const empty = { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0, x: 0, y: 0 } as DOMRect;
  return [
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return isSlot(this) ? box : empty;
    }),
    ...(['clientLeft', 'clientTop', 'clientWidth', 'clientHeight'] as const).map((key, i) =>
      vi.spyOn(Element.prototype, key, 'get').mockImplementation(function (this: Element) {
        return isSlot(this) ? [1, 1, 400, 320][i]! : 0;
      }),
    ),
  ];
}
let layout: { mockRestore(): void }[] = [];

let roots = 0;
beforeEach(() => {
  roots++;
  onScreen = true;
  vi.stubGlobal('IntersectionObserver', OnScreenObserver);
  layout = layOutSlot();
  // These tests run the page, so this client has the isolated renderer (the desktop app on macOS; see the last tests).
  native.htmlPreviewSupported.mockReset();
  native.htmlPreviewSupported.mockResolvedValue(true);
  for (const call of [native.htmlPreviewOpen, native.htmlPreviewPlace, native.htmlPreviewClose]) {
    call.mockReset();
    call.mockResolvedValue(undefined);
  }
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
  probe.verifyIsolation.mockResolvedValue({ verified: true });
  probe.forgetIsolation.mockReset();
});
afterEach(() => {
  vi.unstubAllGlobals();
  for (const spy of layout) spy.mockRestore();
});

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
  fireEvent.click(await screen.findByTestId('html-preview-hr-run'));
  await waitFor(() => expect(frame()).not.toBeNull());
  return frame()!;
}

/** The document the renderer was opened with. */
function opened(): string {
  expect(native.htmlPreviewOpen).toHaveBeenCalledTimes(1);
  return native.htmlPreviewOpen.mock.calls[0]![1] as string;
}

it.each([
  ['Claude', REFERENCE],
  ['Codex', CODEX],
])(
  'mounts a %s preview only when asked, in the isolated renderer behind the host policy',
  async (_provider, result) => {
    show({ result });
    expect(screen.getByTestId('chat-row-hr')).toHaveTextContent('Published');
    expect(screen.getByTestId('chat-row-hr-receipt')).toHaveTextContent('4 KB');
    expect(await screen.findByTestId('html-preview-hr-run')).toBeEnabled();
    expect(frame()).toBeNull();
    expect(api.getHtmlPreview).not.toHaveBeenCalled();
    expect(native.htmlPreviewOpen).not.toHaveBeenCalled();

    const slot = await run();
    // Resolved through this row's own call: the daemon answers only for the call that published it.
    expect(api.getHtmlPreview).toHaveBeenCalledWith('chat-fixture', 'hp_0123', 'hr', expect.any(AbortSignal));
    // The page never enters the app's own document: the row holds an empty slot.
    expect(slot).toBeEmptyDOMElement();
    expect(slot).toHaveAttribute('aria-label', 'Counter');
    expect(document.querySelector('iframe')).toBeNull();
    await waitFor(() => expect(native.htmlPreviewOpen).toHaveBeenCalled());
    const doc = opened();
    expect(doc.indexOf('Content-Security-Policy')).toBeLessThan(doc.indexOf(PAGE));
    expect(doc).toContain("connect-src 'none'");
    expect(doc.endsWith(PAGE)).toBe(true);
  },
);

it('expands and collapses at fixed heights, and stops, closing the renderer', async () => {
  show();
  const box = await run();
  expect(box.style.height).toBe('320px');
  fireEvent.click(screen.getByTestId('html-preview-hr-expand'));
  expect(box.style.height).toBe('640px');
  fireEvent.click(screen.getByTestId('html-preview-hr-expand'));
  expect(box.style.height).toBe('320px');
  await waitFor(() => expect(native.htmlPreviewOpen).toHaveBeenCalled());
  const id = native.htmlPreviewOpen.mock.calls[0]![0] as string;
  fireEvent.click(screen.getByTestId('html-preview-hr-stop'));
  expect(frame()).toBeNull();
  expect(screen.getByTestId('html-preview-hr-run')).toBeEnabled();
  await waitFor(() => expect(native.htmlPreviewClose).toHaveBeenCalledWith(id));
});

it('shows a preview its chat no longer holds as unavailable', async () => {
  api.getHtmlPreview.mockRejectedValue(new ApiRequestError('Preview not found', [], 404));
  show();
  fireEvent.click(await screen.findByTestId('html-preview-hr-run'));
  expect(await screen.findByTestId('html-preview-hr-unavailable')).toHaveTextContent('no longer available');
  expect(frame()).toBeNull();
  expect(screen.queryByTestId('html-preview-hr-retry')).toBeNull();
});

it('keeps the page off when the renderer cannot prove its isolation, naming the checks that failed', async () => {
  const reason = "the app's IPC was reachable (webkit.messageHandlers.ipc); the page could navigate away";
  probe.verifyIsolation.mockResolvedValueOnce({ verified: false, failures: reason.split('; '), reason });
  show();
  fireEvent.click(await screen.findByTestId('html-preview-hr-run'));
  const note = await screen.findByTestId('html-preview-hr-unavailable');
  expect(note).toHaveTextContent(`Failed: ${reason}.`);
  // The refusal names what failed; it does not blame a check that passed.
  expect(note).not.toHaveTextContent('network');
  expect(frame()).toBeNull();
  expect(native.htmlPreviewOpen).not.toHaveBeenCalled();
  await act(async () => fireEvent.click(screen.getByTestId('html-preview-hr-retry')));
  await waitFor(() => expect(frame()).not.toBeNull());
});

it('never opens a page whose slot is off screen when it arrives, and stops it there', async () => {
  // The user scrolled away while the document and the probe were pending.
  onScreen = false;
  show();
  fireEvent.click(await screen.findByTestId('html-preview-hr-run'));
  expect(await screen.findByText('Stopped when it scrolled out of view.')).toBeInTheDocument();
  await act(async () => {});
  expect(frame()).toBeNull();
  expect(native.htmlPreviewOpen).not.toHaveBeenCalled();
});

it('never opens a page whose slot only touches the transcript edge, and stops it there', async () => {
  // The observer counts an edge-to-edge touch as intersecting, but no part of the page would show.
  onScreen = 'edge';
  show();
  fireEvent.click(await screen.findByTestId('html-preview-hr-run'));
  expect(await screen.findByText('Stopped when it scrolled out of view.')).toBeInTheDocument();
  await act(async () => {});
  expect(frame()).toBeNull();
  expect(native.htmlPreviewOpen).not.toHaveBeenCalled();
});

it('says when the host refuses to open the page, and runs it again on retry', async () => {
  native.htmlPreviewOpen.mockRejectedValueOnce('html previews open only after the isolation check passes');
  show();
  fireEvent.click(await screen.findByTestId('html-preview-hr-run'));
  const note = await screen.findByTestId('html-preview-hr-unavailable');
  expect(note).toHaveTextContent(
    "The preview couldn't open: html previews open only after the isolation check passes.",
  );
  expect(frame()).toBeNull();
  expect(screen.queryByTestId('html-preview-hr-stop')).toBeNull();
  // The kept pass is dropped, so the retry probes again before opening.
  expect(probe.forgetIsolation).toHaveBeenCalled();
  await act(async () => fireEvent.click(screen.getByTestId('html-preview-hr-retry')));
  await waitFor(() => expect(native.htmlPreviewOpen).toHaveBeenCalledTimes(2));
  expect(frame()).not.toBeNull();
  expect(probe.verifyIsolation).toHaveBeenCalledTimes(2);
});

it.each([
  ['is in flight', running],
  ['failed', failed],
  ['carries no reference', { result: 'Here is the preview: {"previewId":"hp_0123","bytes":1}' }],
])('offers no preview for a call that %s', async (_what, over) => {
  show(over);
  await act(async () => {});
  expect(screen.queryByTestId('html-preview-hr-run')).toBeNull();
});

it('ignores a reference that did not come from an html_render result', async () => {
  show({ toolName: 'Bash', args: { command: 'echo' } }, [text(REFERENCE)]);
  await act(async () => {});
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
    const seen = (shown: boolean) => act(() => report([entry(shown)], {} as IntersectionObserver));
    seen(true);
    expect(frame()).not.toBeNull();
    seen(false);
    expect(frame()).toBeNull();
    await waitFor(() => expect(native.htmlPreviewClose).toHaveBeenCalled());
    const button = screen.getByTestId('html-preview-hr-run');
    expect(button.parentElement).toHaveStyle({ height: '320px' });
    expect(button.parentElement).toHaveTextContent('Stopped when it scrolled out of view.');
  } finally {
    vi.unstubAllGlobals();
  }
});

it('never runs the page in a client without the isolated renderer (web, mobile, other platforms)', async () => {
  native.htmlPreviewSupported.mockResolvedValue(false);
  show();
  expect(screen.getByTestId('chat-row-hr')).toHaveTextContent('Published');
  expect(screen.getByTestId('chat-row-hr-receipt')).toHaveTextContent('4 KB');
  expect(await screen.findByTestId('html-preview-hr-off')).toHaveTextContent(
    'Interactive previews aren’t available here',
  );
  expect(screen.queryByTestId('html-preview-hr-run')).toBeNull();
  expect(frame()).toBeNull();
  expect(api.getHtmlPreview).not.toHaveBeenCalled();
  expect(probe.verifyIsolation).not.toHaveBeenCalled();
  expect(native.htmlPreviewOpen).not.toHaveBeenCalled();
});
