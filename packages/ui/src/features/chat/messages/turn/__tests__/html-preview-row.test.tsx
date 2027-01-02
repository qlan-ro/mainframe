import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { HtmlPreviewFrame } from '@/features/chat/tools/html-preview/HtmlPreviewFrame';
import { ConversationVisibility } from '@/features/chat/runtime/conversation-visibility';
import { ApiRequestError } from '@/lib/api/http';
import { getHost } from '@/lib/host';
import { useUiPrefs } from '@/store/ui-prefs';
import { TurnFixture, assistant, chatWork, failed, running, stamps, text, tool, user } from './fixtures';

const api = vi.hoisted(() => ({ getHtmlPreviewUrl: vi.fn(), readHtmlPreview: vi.fn() }));
vi.mock('@/lib/api/html-previews', () => api);
vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));

const PREVIEW_URL = 'http://127.0.0.1:31500/api/html-preview-document/hp_0123?ticket=test';
const PAGE = '<button onclick="this.textContent=1">0</button>';
const REFERENCE = '{"previewId":"hp_0123","title":"Counter","bytes":4200}';
let report: (visible: boolean, height?: number) => void;

class PreviewObserver {
  constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
    const threshold = Number(options?.threshold ?? 0);
    let previousIntersecting: boolean | undefined;
    let previousAboveThreshold: boolean | undefined;
    report = (visible, height = visible ? 320 : 0) => {
      const intersectionRatio = height / 320;
      const aboveThreshold = intersectionRatio >= threshold;
      if (visible === previousIntersecting && aboveThreshold === previousAboveThreshold) return;
      previousIntersecting = visible;
      previousAboveThreshold = aboveThreshold;
      callback(
        [
          {
            isIntersecting: visible,
            intersectionRatio,
            intersectionRect: { width: 400, height },
          } as IntersectionObserverEntry,
        ],
        this as unknown as IntersectionObserver,
      );
    };
  }
  observe() {}
  disconnect() {}
}

let roots = 0;
beforeEach(() => {
  roots++;
  vi.stubGlobal('IntersectionObserver', PreviewObserver);
  useUiPrefs.setState({ finishedWork: 'open' });
  api.getHtmlPreviewUrl.mockReset();
  api.getHtmlPreviewUrl.mockResolvedValue(PREVIEW_URL);
});
afterEach(() => vi.unstubAllGlobals());

function show(over: object = {}, extra: ReturnType<typeof text>[] = []) {
  const part = tool({
    toolCallId: 'hr',
    toolName: 'mcp__mainframe__html_render',
    args: { title: 'Counter', htmlBytes: PAGE.length }, // the daemon drops the document from the call
    result: REFERENCE,
    ...over,
  });
  const messages = [
    user('Show it'),
    assistant([tool(), part, ...extra, text('Done')], 'message', {
      stamps: stamps('user', ['work', 'work', ...extra.map(() => 'work' as const), 'answer']),
    }),
  ];
  const conversation = (active: boolean) => (
    <ConversationVisibility.Provider value={active}>
      <TurnFixture rootId={`hr-${roots}`} messages={messages} />
    </ConversationVisibility.Provider>
  );
  const { rerender } = render(conversation(true));
  return (active: boolean) => rerender(conversation(active));
}

const frame = () => screen.queryByTestId<HTMLIFrameElement>('html-preview-hr-frame');

it('mounts in a sandbox only while it shows in the chat in front, and stops loading when it leaves', async () => {
  const setActive = show();
  const loads = api.getHtmlPreviewUrl.mock.calls;
  expect(screen.queryByTestId('chat-row-hr')).toBeNull();
  act(() => report(true, 0));
  expect(frame()).toBeNull();
  expect(loads).toHaveLength(0);
  act(() => report(true));
  expect(frame()).toBeNull();
  const iframe = await screen.findByTestId('html-preview-hr-frame');
  expect(iframe).toHaveAttribute('sandbox', 'allow-scripts');
  expect(iframe).toHaveAttribute('referrerpolicy', 'no-referrer');
  expect(iframe).toHaveAttribute('allow', '');
  expect(iframe).toHaveAttribute('src', PREVIEW_URL);
  expect(loads[0]).toEqual([expect.any(String), 'hp_0123', 'hr', expect.any(AbortSignal)]);
  act(() => report(true, 0));
  expect(frame()).toBeNull();
  expect(loads[0]![3].aborted).toBe(true);

  act(() => report(true));
  const shownAgain = await screen.findByTestId('html-preview-hr-frame');
  setActive(false);
  expect(frame()).toBeNull();
  expect(screen.queryByTestId('chat-row-hr')).toBeNull();
  expect(loads[1]![3].aborted).toBe(true);
  setActive(true);
  expect(frame()).toBeNull();
  act(() => report(true));
  expect(await screen.findByTestId('html-preview-hr-frame')).not.toBe(shownAgain);
});

it('keeps the borderless preview inline when the finished work folds', async () => {
  useUiPrefs.setState({ finishedWork: 'fold' });
  show();
  const [toggle] = chatWork();
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  act(() => report(true));
  const iframe = await screen.findByTitle('Counter');
  expect(iframe).toHaveClass('border-0', 'bg-transparent');
  expect(iframe.closest('[data-work-turn]')).toBeNull();
  expect(iframe.compareDocumentPosition(screen.getByText('Done')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(toggle!);
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  fireEvent.click(toggle!);
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(frame()).toBe(iframe);
});

it('saves the page under its title from its … menu', async () => {
  const save = vi.spyOn(getHost().fs, 'saveDownload').mockResolvedValue();
  api.readHtmlPreview.mockResolvedValue(PAGE);
  show();
  act(() => report(true));
  fireEvent.keyDown(await screen.findByRole('button', { name: 'Actions for Counter' }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Save to Downloads' }));
  await waitFor(() => expect(save).toHaveBeenCalledWith('Counter.html', PAGE));
  expect(api.readHtmlPreview).toHaveBeenCalledWith(expect.any(String), 'hp_0123', 'hr');
});

it('offers no saving on the phone, which has no Downloads folder', async () => {
  document.documentElement.dataset.transcriptDensity = 'touch';
  onTestFinished(() => void delete document.documentElement.dataset.transcriptDensity);
  show();
  act(() => report(true));
  expect(await screen.findByTitle('Counter')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Actions for Counter' })).toBeNull();
});

it('says in its place why a preview is not shown, and retries one that could not be fetched', async () => {
  const unavailable = () => screen.findByTestId('html-preview-hr-unavailable');
  api.getHtmlPreviewUrl.mockRejectedValueOnce(new Error('offline'));
  show();
  act(() => report(true));
  expect(await unavailable()).toHaveTextContent('The worker didn’t send it');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByTitle('Counter')).toBeInTheDocument();

  act(() => report(false));
  api.getHtmlPreviewUrl.mockRejectedValueOnce(new ApiRequestError('Not found', [], 404));
  act(() => report(true));
  expect(await unavailable()).toHaveTextContent('This preview is no longer available.');
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
});

it('validates, throttles and clamps frame heights', async () => {
  vi.useFakeTimers();
  try {
    show();
    act(() => report(true));
    // Inside `act`, so the frame listens before the first message.
    await act(() => vi.advanceTimersByTimeAsync(120));
    const iframe = frame()!;
    const send = (source: Window | null, height: unknown) =>
      window.dispatchEvent(new MessageEvent('message', { source, data: { type: 'mainframe-preview-height', height } }));
    act(() => {
      send(window, 500);
      send(iframe.contentWindow, '500');
      send(iframe.contentWindow, Infinity);
      vi.advanceTimersByTime(100);
    });
    expect(iframe.style.height).toBe('320px');
    act(() => {
      send(iframe.contentWindow, 400);
      send(iframe.contentWindow, 800);
      vi.advanceTimersByTime(99);
    });
    expect(iframe.style.height).toBe('320px');
    act(() => vi.advanceTimersByTime(1));
    expect(iframe.style.height).toBe('640px');
  } finally {
    vi.useRealTimers();
  }
});

it('replaces an unresponsive frame with an inline error', () => {
  vi.useFakeTimers();
  try {
    render(<HtmlPreviewFrame url={PREVIEW_URL} title="Counter" testId="preview" height={320} onHeight={vi.fn()} />);
    expect(screen.getByTestId('preview')).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(15_000));
    expect(screen.queryByTestId('preview')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Stop page' })).toBeNull();
    expect(screen.getByText('Couldn’t show the preview.')).toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

it.each([
  ['is in flight', running],
  ['failed', failed],
  ['carries no reference', { result: 'An ordinary result' }],
])('keeps the normal row for a call that %s', (_what, override) => {
  show(override);
  expect(screen.queryByTestId('html-preview-hr-slot')).toBeNull();
  expect(api.getHtmlPreviewUrl).not.toHaveBeenCalled();
});

it('keeps the receipt when the client cannot observe visibility', () => {
  vi.stubGlobal('IntersectionObserver', undefined);
  show();
  expect(screen.getByTestId('chat-row-hr-receipt')).toHaveTextContent('4 KB');
  expect(screen.getByText('Interactive previews aren’t available here.')).toBeInTheDocument();
  expect(api.getHtmlPreviewUrl).not.toHaveBeenCalled();
});

it('gets a fresh ticket when starting a stopped chat preview', async () => {
  show();
  act(() => report(true));
  fireEvent.click(await screen.findByRole('button', { name: 'Stop page' }));
  api.getHtmlPreviewUrl.mockResolvedValueOnce(PREVIEW_URL + 'new');
  fireEvent.click(screen.getByRole('button', { name: 'Run' }));
  expect(await screen.findByTitle('Counter')).toHaveAttribute('src', PREVIEW_URL + 'new');
});
