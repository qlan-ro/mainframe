/** The HTML pages and images a reply mentions: shown under it with the setting on, opened from their link either way. */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ThreadMessage } from '@assistant-ui/react';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { useUiPrefs } from '@/store/ui-prefs';
import type { AcpChatController } from '../../controller/acp-chat-controller';
import { NativeMessageActions } from '../../messages/native-message-actions';
import { assistant, stamps, text, user } from '../../messages/turn/__tests__/fixtures';
import { show } from '../../messages/turn/__tests__/transcript-harness';
import { MarkdownBody } from '../../parts/markdown-text';
import { buildChatExtras } from '../../runtime/chat-extras';

const mocks = vi.hoisted(() => ({ page: vi.fn(), image: vi.fn(), intent: vi.fn() }));
vi.mock('@/lib/api/workspace-html', () => ({ getWorkspaceHtmlPreview: mocks.page }));
vi.mock('@/lib/api/files', async (original) => ({ ...(await original<object>()), getFileForView: mocks.image }));
vi.mock('@/store/surface-intents', () => ({ emitSurfaceIntent: mocks.intent }));
vi.mock('../../messages/AssistantForkAction', () => ({ AssistantForkAction: () => null }));

beforeEach(() => {
  mocks.intent.mockReset();
  mocks.page.mockReset().mockResolvedValue({ absolutePath: '/tmp/x.html', access: 'external', srcDoc: '<h1>X</h1>' });
  mocks.image.mockReset().mockResolvedValue({ content: 'aGk=', external: true });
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

it('draws the page and the image a reply mentions, and opens one from its header', async () => {
  show(reply('I wrote the report in /tmp/x.html, image at img.png.'), { extras });
  await settle();
  expect(files()).toEqual(['x.html', 'img.png']);
  const target = { projectId: 'project', chatId: 'chat-fixture', path: '/tmp/x.html' };
  expect(mocks.page).toHaveBeenCalledExactlyOnceWith(target, expect.anything());
  expect(mocks.image).toHaveBeenCalledExactlyOnceWith(0, 'project', 'img.png', 'chat-fixture', { base64: true });
  const page = within(screen.getByTestId('chat-file-x.html')).getByTitle('x.html');
  expect(page).toHaveAttribute('sandbox', '');
  expect(page).toHaveAttribute('srcdoc', '<h1>X</h1>');
  expect(screen.getByAltText('img.png')).toHaveAttribute('src', 'data:image/png;base64,aGk=');
  fireEvent.click(screen.getByRole('button', { name: 'Open x.html' }));
  expect(mocks.intent).toHaveBeenCalledExactlyOnceWith({ type: 'open-file', path: '/tmp/x.html' });
});

it.each([
  ['links and code', 'See [it](/r/a.html), `out/b.htm` and **c.JPG**.', ['a.html', 'b.htm', 'c.JPG']],
  ['a file named twice, once', '/r/a.html, again /r/a.html:12', ['a.html']],
  ['the last three', '1.png 2.png 3.png 4.png', ['2.png', '3.png', '4.png']],
  ['no web address', 'https://x.dev/a.html [w](https://x.dev/b.png) x.dev/c.html', []],
  ['no fenced path, drawn image or other file', '![d](/r/d.png) a.html.bak /r/a.md\n\n```\n/r/b.html\n```', []],
])('shows %s', async (_name, answer, names) => {
  show(reply(answer), { extras });
  await settle();
  expect(files()).toEqual(names);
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

it('shows nothing for a file it cannot read', async () => {
  mocks.page.mockRejectedValue(new Error('File not found'));
  show(reply('In /tmp/gone.html'), { extras });
  await settle();
  expect(mocks.page).toHaveBeenCalled();
  expect(files()).toEqual([]);
});

it('on the phone, links only the files it can show', () => {
  render(
    <NativeMessageActions.Provider value={vi.fn()}>
      <MarkdownBody text="[guide](docs/guide.html), /tmp/shot.png, [notes](docs/notes.md) and /tmp/notes.md" />
    </NativeMessageActions.Provider>,
  );
  const links = screen.getAllByRole('link');
  links.forEach((link) => expect(link).not.toHaveAttribute('href'));
  expect(links.map((link) => link.textContent)).toEqual(['guide', '/tmp/shot.png']);
  links.forEach((link) => fireEvent.click(link));
  expect(mocks.intent.mock.calls.map(([intent]) => intent.path)).toEqual(['docs/guide.html', '/tmp/shot.png']);
});
