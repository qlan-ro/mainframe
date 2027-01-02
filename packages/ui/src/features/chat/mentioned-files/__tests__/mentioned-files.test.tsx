/** The HTML pages a reply mentions: shown under it with the setting on. */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ThreadMessage } from '@assistant-ui/react';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { useUiPrefs } from '@/store/ui-prefs';
import type { AcpChatController } from '../../controller/acp-chat-controller';
import { FromAnotherWorker } from '../../links/another-worker';
import { assistant, stamps, text, TurnFixture, user } from '../../messages/turn/__tests__/fixtures';
import { show } from '../../messages/turn/__tests__/transcript-harness';
import { buildChatExtras } from '../../runtime/chat-extras';

const mocks = vi.hoisted(() => ({ page: vi.fn(), linked: vi.fn(), drawn: vi.fn(), intent: vi.fn() }));
vi.mock('@/lib/api/workspace-html', () => ({ getWorkspaceHtmlPreview: mocks.page }));
vi.mock('@/lib/api/files', async (original) => ({
  ...(await original<object>()),
  getFileForView: mocks.linked,
  getExternalFile: mocks.drawn,
}));
vi.mock('@/store/surface-intents', () => ({ emitSurfaceIntent: mocks.intent }));
vi.mock('../../messages/AssistantForkAction', () => ({ AssistantForkAction: () => null }));

beforeEach(() => {
  mocks.intent.mockReset();
  mocks.page.mockReset().mockResolvedValue({ absolutePath: '/tmp/x.html', access: 'external', srcDoc: '<h1>X</h1>' });
  mocks.linked.mockReset().mockResolvedValue({ content: 'aGk=', external: true });
  mocks.drawn.mockReset().mockResolvedValue('aGk=');
  useUiPrefs.setState({ showMentionedFiles: true });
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
afterEach(() => vi.unstubAllGlobals());

const reply = (answer: string, running = false): ThreadMessage[] => [
  user('Go'),
  assistant([text(answer)], 'reply', running ? { running } : { stamps: stamps('user', ['answer']) }),
];
const chatConfig = { id: 'chat-fixture', projectId: 'project' } as never;
const extras = buildChatExtras({} as AcpChatController, 31415, {
  ...createChatThreadState('chat-fixture'),
  chatConfig,
});
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 160)));
const files = () =>
  screen.queryAllByTestId(/^chat-file-(?!open|ref)/).map((node) => node.querySelector('span')!.textContent);

it('draws the page a reply mentions, and opens it from its header', async () => {
  show(reply('I wrote the report in /tmp/x.html.'), { extras });
  await settle();
  expect(files()).toEqual(['x.html']);
  const target = { projectId: 'project', chatId: 'chat-fixture', path: '/tmp/x.html' };
  expect(mocks.page).toHaveBeenCalledExactlyOnceWith(target, expect.anything());
  const page = within(screen.getByTestId('chat-file-x.html')).getByTitle('x.html');
  expect(page).toHaveAttribute('sandbox', '');
  expect(page).toHaveAttribute('srcdoc', '<h1>X</h1>');
  fireEvent.click(screen.getByRole('button', { name: 'Open x.html' }));
  expect(mocks.intent).toHaveBeenCalledExactlyOnceWith({ type: 'open-file', path: '/tmp/x.html' });
});

it('leaves pictures a reply only links as links, and draws one it embeds', async () => {
  show(
    reply(
      '- [page.html](/r/page.html)\n- [page-1200.png](/r/page-1200.png)\n- [page-390.png](/r/page-390.png)\n- shot.png\n\n![After](/r/after.png)',
    ),
    { extras },
  );
  await settle();
  expect(files()).toEqual(['page.html']);
  expect(screen.getByText('page-1200.png')).toBeInTheDocument();
  expect(mocks.linked).not.toHaveBeenCalled();
  expect(screen.getByAltText('After')).toHaveAttribute('src', 'data:image/png;base64,aGk=');
});

it.each([
  ['links and code', 'See [it](/r/a.html), `out/b.htm` and **c.HTML**.', ['a.html', 'b.htm', 'c.HTML']],
  ['a page after an open bracket', 'Range [0, 5) in /r/a.html, see [b.md](/r/b.md)', ['a.html']],
  ['a file named twice, once', '/r/a.html, again /r/a.html:12', ['a.html']],
  ['the last three', '1.html 2.html 3.html 4.html', ['2.html', '3.html', '4.html']],
  ['no web address', 'https://x.dev/a.html [w](https://x.dev/b.png) x.dev/c.html', []],
  ['no fenced path, drawn image or other file', '![d](/r/d.png) a.html.bak /r/a.md\n\n```\n/r/b.html\n```', []],
])('shows %s', async (_name, answer, names) => {
  show(reply(answer), { extras });
  await settle();
  expect(files()).toEqual(names);
});

it('reads a page whose path has a space by its full path', async () => {
  show(reply('[report.html](</r/My App/report.html>)'), { extras });
  await settle();
  expect(files()).toEqual(['report.html']);
  expect(mocks.page.mock.calls.map(([target]) => target.path)).toEqual(['/r/My App/report.html']);
});

it.each([
  ['with the setting off', () => useUiPrefs.setState({ showMentionedFiles: false }), false],
  ['while the reply is still running', () => undefined, true],
])('reads nothing %s', async (_name, arrange, running) => {
  arrange();
  show(reply('In /tmp/x.html', running), { extras, isRunning: running });
  await settle();
  expect(files()).toEqual([]);
  expect(mocks.page).not.toHaveBeenCalled();
});

it('reads nothing for a reply from another worker', async () => {
  render(
    <FromAnotherWorker value={true}>
      <TurnFixture rootId="another-worker" messages={reply('In /tmp/x.html')} extras={extras} />
    </FromAnotherWorker>,
  );
  await settle();
  expect(files()).toEqual([]);
  expect(mocks.page).not.toHaveBeenCalled();
});

it('shows nothing for a file it cannot read', async () => {
  mocks.page.mockRejectedValue(new Error('File not found'));
  show(reply('In /tmp/gone.html'), { extras });
  await settle();
  expect(mocks.page).toHaveBeenCalled();
  expect(files()).toEqual([]);
});
