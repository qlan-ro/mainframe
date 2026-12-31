import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BotTranscript } from './BotTranscript';
import { installBridge } from './native-bridge';

const publish = vi.fn();
let root: Root;

beforeEach(() => {
  window.ReactNativeWebView = { postMessage: (json) => publish(JSON.parse(json)) };
  root = createRoot(document.body.appendChild(document.createElement('div')));
  installBridge({
    init: vi.fn(),
    openChat: vi.fn(),
    showBot: (chat) => root.render(<BotTranscript chat={chat} />),
  });
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
  cleanup();
  document.body.innerHTML = '';
  publish.mockReset();
  delete window.ReactNativeWebView;
  delete window.mainframeTranscriptReceive;
});

const rows = [
  { id: 'q', role: 'user', text: 'How do I **build**?', complete: true },
  { id: 'a', role: 'assistant', text: 'Run `pnpm build`:\n\n- types\n- **ui**', complete: true },
];
const show = (chat: object) =>
  act(() =>
    window.mainframeTranscriptReceive!({
      version: 1,
      requestId: 'r1',
      type: 'show-bot-chat',
      chat: { id: 's1', name: 'Coordinator', running: false, rows, ...chat },
      display: { theme: 'light', fontScale: 1, showRunningSteps: false },
    }),
  );

it('renders an answer’s Markdown without a worker, and follows the rows it is sent', async () => {
  await show({});
  expect(publish).toHaveBeenLastCalledWith({ version: 1, type: 'result', requestId: 'r1', ok: true });
  expect(screen.getByText('ui').tagName).toBe('STRONG');
  expect(screen.getAllByRole('listitem')).toHaveLength(2);
  expect(screen.queryByText(/\*\*ui\*\*/)).toBeNull();

  await show({ rows: [...rows, { id: 'q2', role: 'user', text: 'And then?', complete: true, stopped: true }] });
  expect(screen.getByText('And then?')).toBeVisible();
  expect(screen.getByTestId('shared-bot-stopped')).toBeVisible();
});

it('links no file or local server of the bot’s worker, and keeps web links', async () => {
  const text =
    'Runs at http://localhost:3000, or [here](http://127.0.0.1:3000/a). ' +
    'Fixed in /srv/bot/login.ts:42 and `src/login.ts`, ' +
    'see [the form](src/form.ts) and [the docs](https://x.dev/a). ![Chart](/srv/bot/chart.png)';
  await show({ rows: [rows[0], { ...rows[1], text }] });
  expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual(['the docs']);
  expect(screen.getByTestId('chat-answer')).toHaveTextContent(
    'Runs at http://localhost:3000, or here (http://127.0.0.1:3000/a). ' +
      'Fixed in /srv/bot/login.ts:42 and src/login.ts, ' +
      'see the form (src/form.ts) and the docs. Chart (image unavailable)',
  );
});

it('hands an answer’s Markdown to the phone for its own actions', async () => {
  await show({});
  await userEvent.click(screen.getAllByRole('button', { name: 'Message actions' })[1]!);
  expect(publish.mock.lastCall![0]).toMatchObject({
    type: 'message-actions',
    chatId: 'shared-bot',
    markdown: rows[1]!.text,
  });
});

it('refuses rows it cannot read', async () => {
  await show({ rows: [{ id: 'x', role: 'system', text: '', complete: true }] });
  expect(publish.mock.lastCall![0]).toMatchObject({ type: 'result', ok: false });
});

it('keeps Copy and Read aloud beside More when the WebView lacks both APIs', async () => {
  vi.stubGlobal('navigator', Object.create(navigator, { clipboard: { value: undefined } }));
  vi.stubGlobal('speechSynthesis', undefined);
  await show({});
  const tap = (name: string) => screen.getAllByRole('button', { name })[1]!.click();
  tap('Copy message');
  expect(publish.mock.lastCall?.[0]).toMatchObject({
    type: 'message-actions',
    action: 'copy',
    chatId: 'shared-bot',
    text: expect.stringContaining('Run pnpm build'),
  });
  tap('Read aloud');
  expect(publish.mock.lastCall?.[0]).toMatchObject({
    type: 'message-actions',
    action: 'read',
    markdown: rows[1]!.text,
  });
});

it('asks for a permission in the chat, sends the answer once, and gives the card back when it did not arrive', async () => {
  const ask = { id: 'ask1', toolName: 'Bash', input: { command: 'git push' } };
  await show({ running: true, request: { ...ask, attempt: 0 } });
  await act(async () => {});
  const reject = async () => {
    // The card takes no press for half a second.
    await act(() => new Promise((resolve) => setTimeout(resolve, 600)));
    await userEvent.dblClick(screen.getByRole('button', { name: 'Deny' }));
  };
  const answers = () => publish.mock.calls.filter(([event]) => event.type === 'bot-answer');
  await reject();
  expect(answers()).toEqual([[{ version: 1, type: 'bot-answer', id: 'ask1', answer: 'deny' }]]);
  await show({ running: true, request: { ...ask, attempt: 1 } });
  await act(async () => {});
  await reject();
  expect(answers()).toHaveLength(2);
});

it('keeps the steps away until the answer is held, then leads to them and back', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const step = { id: 't', role: 'tool', text: 'Read', complete: true };
  await show({ rows: [rows[0], step, { ...rows[1], text: 'It is ready.' }] });
  const line = () => screen.getByRole('button', { name: 'See 1 step' }).closest('[data-expanded]');
  expect(line()).toHaveAttribute('data-expanded', 'false');
  fireEvent.pointerDown(screen.getByText('It is ready.'), { pointerType: 'touch', isPrimary: true });
  act(() => void vi.advanceTimersByTime(600));
  expect(line()).toHaveAttribute('data-expanded', 'true');
  vi.useRealTimers();
  fireEvent.click(screen.getByRole('button', { name: 'See 1 step' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Back to the answers' }));
  expect(screen.queryByRole('button', { name: 'Back to the answers' })).toBeNull();
});
