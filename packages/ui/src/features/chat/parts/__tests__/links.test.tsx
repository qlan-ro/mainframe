/** The links of a reply, web and file: opening, selecting across them (#396), their menus and the file preview (#355). */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { buildTurns } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/build-turns';
import { FilePreviewMessage } from '../../links/FilePreview';
import { NativeMessageActions } from '../../messages/native-message-actions';
import { MessagePathContextMenu } from '../../messages/MessagePathContextMenu';
import { NO_CHILDREN } from '../../messages/turn/live-children';
import { NestedTurnsProvider } from '../../messages/turn/nested-turns';
import { NestedTranscriptScope } from '../../messages/turn/transcript-scope';
import { SmartLink } from '../../smart-actions/SmartLink';
import { ChatFileBasesContext } from '../../tools/chat-file-bases';
import { normalizeMessages } from '../../view-model/aui-bridge';
import { ReplyPaths } from '../ReplyPaths';

const { getFileForView, emitSurfaceIntent, openExternal } = vi.hoisted(() => ({
  getFileForView: vi.fn(),
  emitSurfaceIntent: vi.fn(),
  openExternal: vi.fn(() => Promise.resolve()),
}));
vi.mock('@/lib/api/files', () => ({ getFileForView }));
vi.mock('@/store/surface-intents', () => ({ emitSurfaceIntent }));
vi.mock('@/lib/host', () => ({ useHost: () => ({ shell: { openExternal } }) }));

const writeText = vi.fn();
const TREE = { daemonId: 'test', port: 4321, projectId: 'project', chatId: 'chat' };

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  for (const mock of [getFileForView, emitSurfaceIntent, writeText]) mock.mockReset();
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  useActiveBasesStore.setState({ bases: { projectPath: '/repo' }, scopeKey: null, tree: TREE });
});
afterEach(() => {
  vi.useRealTimers();
  window.getSelection()?.removeAllRanges();
});

/** jsdom has no layout, so x counts characters across the link and any following prose. */
function press(link: HTMLElement, from: number, to: number, following?: Node): boolean {
  const text = [...link.childNodes].find((node) => node.nodeType === Node.TEXT_NODE)!;
  const length = link.textContent.length;
  document.caretRangeFromPoint = (x: number) => {
    const range = document.createRange();
    if (following && x >= length) range.setStart(following, x - length);
    else range.setStart(text, x);
    return range;
  };
  fireEvent.mouseDown(link, { button: 0, clientX: from });
  if (to !== from) fireEvent.mouseMove(document, { clientX: to });
  fireEvent.mouseUp(link, { clientX: to });
  return fireEvent.click(link, { clientX: to });
}

const file = (path: string, line?: number, character?: number) => ({ type: 'open-file', path, line, character });
it.each([
  ['https://example.com/a', { type: 'open-url-tab', url: 'https://example.com/a' }],
  ['/repo/src/a.ts', file('/repo/src/a.ts')],
  ['src/a.ts', file('src/a.ts')],
  ['src/a.ts#L42C3', file('src/a.ts#L42C3')],
  ['file:///repo/src/a.ts', file('file:///repo/src/a.ts')],
  ['/repo/src/a.ts:42:7', file('/repo/src/a.ts', 41, 6)],
])('%s opens in the app on a click, and a drag across it selects its words instead', (href, intent) => {
  render(
    <TooltipProvider>
      <SmartLink href={href}>read this file</SmartLink>
    </TooltipProvider>,
  );
  const link = screen.getByRole('link', { name: 'read this file' });
  expect(link).toHaveAttribute('draggable', 'false');
  expect(link).not.toHaveClass('select-none');

  press(link, 5, 9);
  expect(String(window.getSelection())).toBe('this');
  expect(emitSurfaceIntent).not.toHaveBeenCalled();

  act(() => void vi.advanceTimersByTime(0));
  fireEvent.click(link);
  const followed = press(link, 5, 5);
  expect(emitSurfaceIntent.mock.calls).toEqual([[intent], [intent]]);
  expect(followed).toBe(false);
  expect(openExternal).not.toHaveBeenCalled();
});

it.each([
  ['Copied', () => Promise.resolve()],
  ['Copy failed', () => Promise.reject(new Error('document is not focused'))],
])('a web link opens only its own menu, whose Copy link says "%s" and closes', async (label, write) => {
  writeText.mockImplementation(write);
  render(
    <TooltipProvider>
      <MessagePathContextMenu>
        <SmartLink href="https://example.com">site</SmartLink>
      </MessagePathContextMenu>
    </TooltipProvider>,
  );
  fireEvent.contextMenu(screen.getByRole('link'));
  expect(screen.queryByTestId('tool-card-path-copy-absolute')).toBeNull();
  const copy = screen.getByTestId('chat-link-copy');
  expect(copy).toHaveTextContent('Copy link');

  fireEvent.click(copy);
  await act(async () => {});
  expect(writeText).toHaveBeenCalledWith('https://example.com');
  expect(copy).toHaveTextContent(label);
  act(() => void vi.advanceTimersByTime(1000));
  expect(screen.queryByTestId('chat-link-copy')).toBeNull();
});

it('a file link has a file’s menu, and opens and copies the file of its own chat’s worktree', async () => {
  render(
    <ChatFileBasesContext.Provider value={{ worktreePath: '/wt/kid', projectPath: '/repo' }}>
      <SmartLink href="src/a.ts">a.ts</SmartLink>
    </ChatFileBasesContext.Provider>,
  );
  const link = screen.getByRole('link');
  fireEvent.click(link);
  expect(emitSurfaceIntent).toHaveBeenCalledWith(file('/wt/kid/src/a.ts'));

  fireEvent.contextMenu(link);
  expect(screen.getByTestId('chat-fileref-open-src/a.ts')).toBeInTheDocument();
  for (const item of ['chat-link-open', 'chat-link-copy', 'chat-link-copy-url']) {
    expect(screen.queryByTestId(item)).toBeNull();
  }
  fireEvent.click(screen.getByTestId('chat-fileref-copy-absolute-src/a.ts'));
  fireEvent.click(screen.getByTestId('chat-fileref-copy-relative-src/a.ts'));
  await act(async () => {});
  expect(writeText.mock.calls).toEqual([['/wt/kid/src/a.ts'], ['src/a.ts']]);
});

it('leaves file references as plain text for native message actions on touch', () => {
  render(
    <NativeMessageActions.Provider value={vi.fn()}>
      <SmartLink href="/repo/docs/a.md">Document</SmartLink>
    </NativeMessageActions.Provider>,
  );
  expect(screen.queryByRole('link')).toBeNull();
  fireEvent.click(screen.getByText('Document'));
  expect(emitSurfaceIntent).not.toHaveBeenCalled();
});

it('reads a file only once its preview opens, and describes the link with it', async () => {
  getFileForView.mockResolvedValue({ content: 'export const port = 5173;' });
  render(<SmartLink href="src/server.ts">server</SmartLink>);
  expect(getFileForView).not.toHaveBeenCalled();

  const link = screen.getByRole('link');
  fireEvent.focus(link);
  expect(await within(screen.getByRole('tooltip')).findByText('export const port = 5173;')).toBeVisible();
  expect(getFileForView.mock.calls).toEqual([[4321, 'project', 'src/server.ts', 'chat']]);
  expect(link).toHaveAccessibleDescription('export const port = 5173;');
  expect(document.getElementById(link.getAttribute('aria-describedby')!)).toHaveAttribute('aria-live', 'polite');
});

it.each([
  ['the right padding', ''],
  ['the following word', ' returns'],
])('dragging to %s skips the file preview', async (_end, suffix) => {
  getFileForView.mockResolvedValue({ content: 'export const route = "Island Express";' });
  const label = 'src/a.ts:12';
  render(
    <p>
      <ReplyPaths text={label} inlineCode={(content) => <code>{content}</code>} /> returns a time
    </p>,
  );
  const link = screen.getByRole('link', { name: label });
  fireEvent.focus(link);
  expect(await within(screen.getByRole('tooltip')).findByText(/Island Express/)).toBeVisible();
  press(link, 0, label.length + suffix.length, screen.getByRole('paragraph').lastChild!);
  expect(String(window.getSelection())).toBe(label + suffix);
  expect(emitSurfaceIntent).not.toHaveBeenCalled();
});

const nestedBases = { projectPath: '/repo', worktreePath: '/repo/.worktrees/x' };

it('previews the checkout and worktree copies of the same file separately', async () => {
  useActiveBasesStore.setState({ bases: nestedBases });
  getFileForView.mockImplementation(async (_port, _project, path) => ({
    content: path === '/repo/src/a.ts' ? 'checkout' : 'worktree',
  }));
  render(
    <>
      <SmartLink href="/repo/src/a.ts">original</SmartLink>
      <SmartLink href="src/a.ts">copy</SmartLink>
    </>,
  );
  for (const [name, content, key] of [
    ['original', 'checkout', '/repo/src/a.ts'],
    ['copy', 'worktree', 'src/a.ts'],
  ] as const) {
    const link = screen.getByRole('link', { name });
    expect(link).toHaveAttribute('data-testid', `chat-fileref-${key}`);
    fireEvent.focus(link);
    const tooltip = within(screen.getByRole('tooltip'));
    expect(tooltip.getByText(key)).toBeVisible();
    expect(await tooltip.findByText(content)).toBeVisible();
    fireEvent.keyDown(link, { key: 'Escape' });
  }
  fireEvent.contextMenu(screen.getByRole('link', { name: 'original' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Copy relative path' }));
  await act(async () => {});
  expect(writeText).toHaveBeenCalledWith('/repo/src/a.ts');
});

it('previews an image as a picture, not as its bytes', async () => {
  getFileForView.mockResolvedValue({ content: 'aGk=', external: true });
  render(<SmartLink href="/tmp/shot.png">shot</SmartLink>);
  fireEvent.focus(screen.getByRole('link', { name: 'shot' }));
  const image = await within(screen.getByRole('tooltip')).findByRole('img');
  expect(image).toHaveAttribute('src', 'data:image/png;base64,aGk=');
  expect(getFileForView).toHaveBeenCalledExactlyOnceWith(0, 'project', '/tmp/shot.png', 'chat', { base64: true });
});

it.each([
  ['project', { projectPath: '/repo' }, 'src/edited.ts', 'src/fallback.ts'],
  ['worktree', nestedBases, '/repo/src/edited.ts', 'src/edited.ts'],
] as const)(
  'shows only the matching turn diff and reads other files once in a %s',
  async (_name, bases, edited, other) => {
    useActiveBasesStore.setState({ bases });
    getFileForView.mockResolvedValue({ content: 'fallback text' });
    const args = { file_path: '/repo/src/edited.ts', old_string: 'old text', new_string: 'changed text' };
    const edit = { type: 'tool-call' as const, toolCallId: 'edit', toolName: 'Edit', args, result: 'ok' };
    const messages = normalizeMessages([
      { id: 'prompt', role: 'user', content: [{ type: 'text', text: 'Edit a file' }] },
      { id: 'reply', role: 'assistant', content: [edit, { type: 'text', text: 'See the files' }] },
    ]);
    const scope = { rootThreadId: 'parent', ancestors: ['nested'], pendingToolIds: new Set<string>(), isRunning: true };
    render(
      <NestedTranscriptScope messageId="parent-message" toolCallId="task" live cancelled={false}>
        <NestedTurnsProvider model={buildTurns(messages, scope)} liveChildren={NO_CHILDREN}>
          <FilePreviewMessage.Provider value="reply">
            <SmartLink href={edited}>edited</SmartLink>
            <SmartLink href={other}>fallback</SmartLink>
          </FilePreviewMessage.Provider>
        </NestedTurnsProvider>
      </NestedTranscriptScope>,
    );
    const preview = async (name: string, text: string | RegExp) => {
      const link = screen.getByRole('link', { name });
      fireEvent.focus(link);
      expect(await within(screen.getByRole('tooltip')).findByText(text)).toBeVisible();
      fireEvent.keyDown(link, { key: 'Escape' });
    };
    await preview('edited', /\+changed text/);
    expect(getFileForView).not.toHaveBeenCalled();
    await preview('fallback', 'fallback text');
    await preview('fallback', 'fallback text');
    expect(getFileForView).toHaveBeenCalledTimes(1);
  },
);
