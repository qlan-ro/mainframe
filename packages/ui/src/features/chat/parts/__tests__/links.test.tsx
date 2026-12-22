/** The links of a reply, web and file: opening, selecting across them (#396), their menus and tooltips (#355). */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { NativeMessageActions } from '../../messages/native-message-actions';
import { MessagePathContextMenu } from '../../messages/MessagePathContextMenu';
import { SmartLink } from '../../smart-actions/SmartLink';
import { ChatFileBasesContext } from '../../tools/chat-file-bases';
import { ReplyPaths } from '../ReplyPaths';

const { emitSurfaceIntent, openExternal, showItemInFolder, daemon } = vi.hoisted(() => ({
  showItemInFolder: vi.fn(() => Promise.resolve()),
  daemon: { isLocal: true },
  emitSurfaceIntent: vi.fn(),
  openExternal: vi.fn(() => Promise.resolve()),
}));
vi.mock('@/store/surface-intents', () => ({ emitSurfaceIntent }));
vi.mock('@/lib/host', () => ({ useHost: () => ({ shell: { openExternal }, fs: { showItemInFolder } }) }));
vi.mock('@/lib/daemon/use-daemon-is-local', () => ({ useDaemonIsLocal: () => daemon.isLocal }));

const writeText = vi.fn();

const nestedBases = { projectPath: '/repo', worktreePath: '/repo/.worktrees/x' };

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  for (const mock of [emitSurfaceIntent, writeText, showItemInFolder]) mock.mockReset();
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  useActiveBasesStore.setState({ bases: { projectPath: '/repo' }, scopeKey: null, tree: null });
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
      <TooltipProvider>
        <SmartLink href="src/a.ts">a.ts</SmartLink>
      </TooltipProvider>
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

it.each([
  ['reveals the file in Finder', true, [['/wt/kid/src/a.ts']]],
  ['offers no Finder for a file on another machine', false, []],
])('a file link’s menu %s', (_name, isLocal, revealed) => {
  daemon.isLocal = isLocal;
  render(
    <ChatFileBasesContext.Provider value={{ worktreePath: '/wt/kid', projectPath: '/repo' }}>
      <TooltipProvider>
        <SmartLink href="src/a.ts">a.ts</SmartLink>
      </TooltipProvider>
    </ChatFileBasesContext.Provider>,
  );
  fireEvent.contextMenu(screen.getByRole('link'));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Reveal in Finder' }));
  expect(showItemInFolder.mock.calls).toEqual(revealed);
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

it('names a file link’s full path in its tooltip, and copies it from there', async () => {
  useActiveBasesStore.setState({ bases: nestedBases });
  render(
    <TooltipProvider>
      <SmartLink href="/repo/src/a.ts">original</SmartLink>
      <SmartLink href="src/a.ts">copy</SmartLink>
    </TooltipProvider>,
  );
  for (const [name, path] of [
    ['original', '/repo/src/a.ts'],
    ['copy', '/repo/.worktrees/x/src/a.ts'],
  ] as const) {
    const link = screen.getByRole('link', { name });
    fireEvent.focus(link);
    expect(screen.getByRole('tooltip')).toHaveTextContent(path);
    fireEvent.click(screen.getByTestId('chat-link-copy-url'));
    await act(async () => {});
    expect(writeText).toHaveBeenLastCalledWith(path);
    fireEvent.keyDown(link, { key: 'Escape' });
  }
  expect(emitSurfaceIntent).not.toHaveBeenCalled();
});

it.each([
  ['the right padding', ''],
  ['the following word', ' returns'],
])('dragging a file path to %s selects it', (_end, suffix) => {
  const label = 'src/a.ts:12';
  render(
    <TooltipProvider>
      <p>
        <ReplyPaths text={label} inlineCode={(content) => <code>{content}</code>} /> returns a time
      </p>
    </TooltipProvider>,
  );
  const link = screen.getByRole('link', { name: label });
  press(link, 0, label.length + suffix.length, screen.getByRole('paragraph').lastChild!);
  expect(String(window.getSelection())).toBe(label + suffix);
  expect(emitSurfaceIntent).not.toHaveBeenCalled();
});
