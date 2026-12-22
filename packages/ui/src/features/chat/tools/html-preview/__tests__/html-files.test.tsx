/** HTML files in the transcript: shown by themselves with the setting on, opened on their own page with it off. */
import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ThreadMessage } from '@assistant-ui/react';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { useUiPrefs } from '@/store/ui-prefs';
import type { AcpChatController } from '../../../controller/acp-chat-controller';
import { NativeMessageActions } from '../../../messages/native-message-actions';
import {
  assistant,
  failed,
  plainList,
  running,
  stamps,
  text,
  tool,
  user,
} from '../../../messages/turn/__tests__/fixtures';
import { header, show } from '../../../messages/turn/__tests__/transcript-harness';
import { MarkdownBody } from '../../../parts/markdown-text';
import { buildChatExtras } from '../../../runtime/chat-extras';
import { HtmlPreviewsProvider } from '../html-previews-context';

const mocks = vi.hoisted(() => ({
  status: vi.fn(),
  live: vi.fn(),
  file: vi.fn(),
  intent: vi.fn(),
  listeners: new Set<(event: { type: string; chatId?: string }) => void>(),
}));
vi.mock('@/lib/api/html-previews', () => ({
  getHtmlPreviewStatus: mocks.status,
  getLiveHtmlUrl: mocks.live,
  getHtmlPreviewUrl: vi.fn(),
}));
vi.mock('@/lib/api/workspace-html', () => ({ getWorkspaceHtmlPreview: mocks.file }));
vi.mock('@/lib/after-first-paint', () => ({ useAfterFirstPaint: () => true, markFirstTranscriptShown: vi.fn() }));
vi.mock('@/store/surface-intents', () => ({ emitSurfaceIntent: mocks.intent }));
vi.mock('@/lib/daemon/ws-client', async (original) => {
  const { daemonWs } = await original<typeof import('@/lib/daemon/ws-client')>();
  vi.spyOn(daemonWs, 'onEvent').mockImplementation((listener) => {
    mocks.listeners.add(listener as never);
    return () => mocks.listeners.delete(listener as never);
  });
  return { daemonWs };
});
vi.mock('../../../messages/AssistantForkAction', () => ({ AssistantForkAction: () => null }));

const LIVE_URL = 'http://127.0.0.1:31500/api/html-preview-document/live?ticket=t';
const document_ = { absolutePath: '/repo/report.html', access: 'project', srcDoc: '<h1>Report</h1>' };

beforeEach(() => {
  mocks.listeners.clear();
  mocks.intent.mockReset();
  mocks.live.mockReset().mockResolvedValue(LIVE_URL);
  mocks.file.mockReset().mockResolvedValue(document_);
  mocks.status.mockReset().mockResolvedValue({ enabled: true, live: null });
  useUiPrefs.setState({ finishedWork: 'open' });
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(private callback: IntersectionObserverCallback) {}
      observe() {
        this.callback([{ isIntersecting: true, intersectionRatio: 1 } as IntersectionObserverEntry], this as never);
      }
      disconnect() {}
    },
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.transcriptDensity;
});

/** React draws what changed as each `act` ends: the setting, the frame coming on screen, then its file. */
async function settle() {
  for (let step = 0; step < 6; step++) await act(() => new Promise((resolve) => setTimeout(resolve, 40)));
}
const write = (path: string, id = path, over: object = {}) =>
  tool({ toolCallId: id, toolName: 'Write', args: { file_path: path, content: '' }, result: 'ok', ...over });

function finished(calls: ReturnType<typeof tool>[], answer: string): ThreadMessage[] {
  const roles = [...calls.map(() => 'work' as const), 'answer' as const];
  return [user('Go'), assistant([...calls, text(answer)], 'reply', { stamps: stamps('user', roles) })];
}

const state = {
  ...createChatThreadState('chat-fixture'),
  chatConfig: { id: 'chat-fixture', projectId: 'project' } as never,
};
const inChat = {
  extras: buildChatExtras({} as AcpChatController, 31415, state),
  wrap: (transcript: React.ReactNode) => <HtmlPreviewsProvider>{transcript}</HtmlPreviewsProvider>,
};
const previews = () => screen.queryAllByTestId(/^html-file-.*(?<!-open)$/).map((node) => node.dataset.testid);
const emit = (event: { type: string; chatId?: string }) =>
  act(async () => mocks.listeners.forEach((send) => send(event)));

it('shows a saved file under its call and keeps it when the turn folds', async () => {
  show(finished([write('/repo/report.html')], 'Done'), inChat);
  await settle();
  expect(previews()).toEqual(['html-file-report.html']);
  expect(mocks.file).toHaveBeenCalledExactlyOnceWith(
    { projectId: 'project', chatId: 'chat-fixture', path: '/repo/report.html' },
    expect.anything(),
  );
  const frame = within(screen.getByTestId('html-file-report.html')).getByTitle('report.html');
  expect(frame).toHaveAttribute('sandbox', '');
  expect(frame).toHaveAttribute('srcdoc', document_.srcDoc);

  fireEvent.click(header());
  expect(header()).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByTitle('report.html')).toBe(frame);
  fireEvent.click(screen.getByTestId('html-file-report.html-open'));
  expect(mocks.intent).toHaveBeenCalledExactlyOnceWith({ type: 'open-file', path: '/repo/report.html' });
});

it.each([
  ['a call’s last version of a file', [write('/r/a.html', 'w1'), write('/r/a.html', 'w2')], 'Done', ['a.html']],
  ['only files that were saved', [write('/r/a.html', 'w1', failed), write('/r/b.css')], 'Done', []],
  [
    'the last three files',
    ['1', '2', '3', '4'].map((n) => write(`/r/${n}.html`)),
    'Done',
    ['2.html', '3.html', '4.html'],
  ],
  ['a Markdown link', [], 'See [it](/r/a.html).', ['a.html']],
  ['a bare path and one in code', [], 'See /r/a.html and `out/b.htm`.', ['a.html', 'b.htm']],
  ['a saved file’s link once', [write('/r/out/a.html')], 'See [it](out/a.html).', ['a.html']],
  ['no web page, fenced path or other file', [], '[w](https://x.dev/a.html) /r/a.md\n\n```\n/r/b.html\n```', []],
])('previews %s', async (_name, calls, answer, names) => {
  show(finished(calls, answer), inChat);
  await settle();
  expect(previews()).toEqual(names.map((name) => `html-file-${name}`));
});

it('leaves a file it cannot read as the link or row it is', async () => {
  mocks.file.mockRejectedValue(new Error('Not found'));
  show(finished([write('/repo/gone.html')], 'Done'), inChat);
  await settle();
  expect(previews()).toEqual([]);
  expect(screen.getByTestId('chat-row-/repo/gone.html')).toBeInTheDocument();
});

it('follows the setting as it changes, on any device', async () => {
  mocks.status.mockResolvedValue({ enabled: false, live: null });
  show(finished([write('/repo/report.html')], 'Done'), inChat);
  await settle();
  expect(previews()).toEqual([]);
  expect(mocks.file).not.toHaveBeenCalled();
  mocks.status.mockResolvedValue({ enabled: true, live: null });
  await emit({ type: 'chat.html_previews_changed', chatId: 'another' });
  expect(previews()).toEqual([]);
  await emit({ type: 'chat.html_previews_changed' });
  expect(previews()).toEqual(['html-file-report.html']);
});

const live = { toolCallId: 'w', title: 'report.html' };
const writing = (over: object) => [
  user('Go'),
  assistant([write('/repo/report.html', 'w', over)], 'reply', { running: true }),
];

it('draws a file while it is written, then the saved one in its place', async () => {
  mocks.status.mockResolvedValue({ enabled: true, live });
  const view = show([user('Go')], { ...inChat, isRunning: true, scroll: plainList() });
  await settle();
  expect(within(screen.getByTestId('live-html')).getByTestId('live-html-frame')).toHaveAttribute('src', LIVE_URL);
  expect(screen.getByTestId('live-html')).toHaveTextContent('Writing report.html');
  view.update(writing(running));
  expect(screen.getByTestId('live-html')).toBeInTheDocument();
  view.update(writing({}));
  await settle();
  expect(screen.queryByTestId('live-html')).toBeNull();
  expect(previews()).toEqual(['html-file-report.html']);
});

it('with the setting off, opens a file being written on a page that outlives the row', async () => {
  mocks.status.mockResolvedValue({ enabled: false, live });
  const view = show([user('Go')], { ...inChat, isRunning: true, scroll: plainList() });
  await settle();
  expect(screen.queryByTestId('live-html-frame')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Open report.html while it is written' }));
  await settle();
  const frame = within(screen.getByTestId('html-page')).getByTestId('live-html-frame');
  expect(frame).toHaveAttribute('src', LIVE_URL);
  expect(mocks.live).toHaveBeenCalledExactlyOnceWith('chat-fixture', 'w', expect.anything());

  mocks.status.mockResolvedValue({ enabled: false, live: null });
  await emit({ type: 'chat.html_previews_changed', chatId: 'chat-fixture' });
  view.update(writing({}));
  expect(screen.queryByTestId('live-html-row')).toBeNull();
  expect(screen.getByTestId('live-html-frame')).toBe(frame);
  fireEvent.click(screen.getByTestId('dialog-close'));
  expect(screen.queryByTestId('html-page')).toBeNull();
});

it('on the phone, opens a tapped file on a page over the chat and lets a failed one be retried', async () => {
  document.documentElement.dataset.transcriptDensity = 'touch';
  mocks.status.mockResolvedValue({ enabled: false, live: null });
  mocks.file.mockRejectedValueOnce(new Error('offline'));
  show(finished([write('/repo/report.html')], 'Done'), {
    ...inChat,
    wrap: (transcript) => (
      <NativeMessageActions.Provider value={vi.fn()}>
        {inChat.wrap(
          <>
            {transcript}
            <MarkdownBody text="[guide](docs/guide.html), /repo/plain.htm and [notes](docs/notes.md)" />
          </>,
        )}
      </NativeMessageActions.Provider>
    ),
  });
  await settle();
  expect(screen.queryByRole('button', { name: 'notes' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'guide' }));
  await settle();
  const page = screen.getByTestId('html-page');
  expect(page).toHaveTextContent('guide.html');
  fireEvent.click(within(page).getByTestId('html-page-retry'));
  await settle();
  expect(within(page).getByTitle('guide.html')).toBeInTheDocument();
  expect(mocks.file).toHaveBeenLastCalledWith(
    { projectId: 'project', chatId: 'chat-fixture', path: 'docs/guide.html' },
    expect.anything(),
  );
  fireEvent.click(screen.getByTestId('dialog-close'));

  for (const [name, title] of [
    ['/repo/plain.htm', 'plain.htm'],
    ['Open /repo/report.html', 'report.html'],
  ] as const) {
    fireEvent.click(screen.getByRole('button', { name }));
    await settle();
    expect(within(screen.getByTestId('html-page')).getByTitle(title)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('dialog-close'));
  }
  expect(mocks.intent).not.toHaveBeenCalled();
});
