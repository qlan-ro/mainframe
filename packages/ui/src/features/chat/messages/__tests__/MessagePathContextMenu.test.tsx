/** The right-click menu of a `[data-file-path]` in a message: open it, copy its path, or leave the webview's own menu. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { ChatFileBasesContext } from '../../tools/chat-file-bases';
import { NativeMessageActions } from '../native-message-actions';
import { MessagePathContextMenu } from '../MessagePathContextMenu';

const emitSurfaceIntent = vi.hoisted(() => vi.fn());
vi.mock('@/store/surface-intents', () => ({ emitSurfaceIntent }));
const writeText = vi.fn();

function Fixture({ filePath = '/w/src/a.ts' }: { filePath?: string }) {
  return (
    <MessagePathContextMenu>
      <span data-file-path={filePath}>
        <span>nested text</span>
      </span>
      <p>plain paragraph, no path</p>
    </MessagePathContextMenu>
  );
}
const stubSelection = (text: string) =>
  vi.spyOn(window, 'getSelection').mockReturnValue({ toString: () => text } as unknown as Selection);
/** False once the menu took the event from the webview: opening it prevents the native one. */
const rightClick = (text = 'nested text') => fireEvent.contextMenu(screen.getByText(text));
const item = (name: 'open' | 'copy-absolute' | 'copy-relative') => screen.getByTestId(`tool-card-path-${name}`);
/** Clicks a copy item and lets the clipboard promise settle, so the feedback lands. */
const copy = (name: 'copy-absolute' | 'copy-relative') =>
  act(async () => {
    fireEvent.click(item(name));
    await Promise.resolve();
  });
/** The feedback closes the menu by itself after about 900ms. */
const waitForClose = () => act(() => vi.advanceTimersByTime(1000));

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  writeText.mockReset().mockResolvedValue(undefined);
  emitSurfaceIntent.mockClear();
  useActiveBasesStore.setState({ bases: { worktreePath: '/w', projectPath: '/p' }, scopeKey: null });
  stubSelection('');
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('MessagePathContextMenu', () => {
  it('offers Open file above the two copies, and opens the path', () => {
    render(<Fixture />);
    expect(rightClick()).toBe(false);
    const items = [item('open'), item('copy-absolute'), item('copy-relative')];
    expect(screen.getAllByRole('menuitem')).toEqual(items);
    for (const entry of items) expect(entry).not.toHaveAttribute('data-disabled');
    fireEvent.click(item('open'));
    expect(emitSurfaceIntent).toHaveBeenCalledExactlyOnceWith({ type: 'open-file', path: '/w/src/a.ts' });
  });

  const otherWorktree = { worktreePath: '/wt/kid', projectPath: '/p' };
  it.each([
    ['under the active base', null, '/w/src/a.ts', '/w/src/a.ts', 'src/a.ts'],
    ['outside every base', null, '/outside/file.ts', '/outside/file.ts', '/outside/file.ts'],
    ['relative to the chat’s own worktree', otherWorktree, 'src/a.ts', '/wt/kid/src/a.ts', 'src/a.ts'],
    ['absolute in the chat’s own worktree', otherWorktree, '/wt/kid/src/a.ts', '/wt/kid/src/a.ts', 'src/a.ts'],
  ])('copies a path %s as absolute and as relative', async (_where, bases, filePath, absolute, relative) => {
    const fixture = <Fixture filePath={filePath} />;
    render(bases ? <ChatFileBasesContext.Provider value={bases}>{fixture}</ChatFileBasesContext.Provider> : fixture);
    rightClick();
    await copy('copy-absolute');
    expect(writeText).toHaveBeenLastCalledWith(absolute);
    waitForClose();
    rightClick();
    await copy('copy-relative');
    expect(writeText).toHaveBeenLastCalledWith(relative);
  });

  it.each([
    ['landed', undefined, 'Copied', 'text-success'],
    ['was refused', new Error('document is not focused'), 'Copy failed', 'text-fail'],
  ])('says on the clicked item alone that its copy %s, then closes and resets', async (_what, error, label, tone) => {
    if (error) writeText.mockRejectedValueOnce(error);
    render(<Fixture />);
    rightClick();
    await copy('copy-absolute');
    expect(item('copy-absolute').textContent).toBe(label);
    expect(item('copy-absolute').querySelector('svg')).toHaveClass(tone);
    expect(item('copy-relative')).toHaveTextContent('Copy Relative Path');
    waitForClose();
    expect(screen.queryByRole('menu')).toBeNull();
    rightClick();
    expect(item('copy-absolute')).toHaveTextContent('Copy Absolute Path');
  });

  it.each([
    ['a selection, even over a path', 'nested text', 'some selected text', false],
    ['prose outside any path', 'plain paragraph, no path', '', false],
    ['a press on a path in touch mode', 'nested text', '', true],
  ])('leaves the webview its own menu on %s', (_what, target, selection, touch) => {
    stubSelection(selection);
    render(
      <NativeMessageActions.Provider value={touch ? vi.fn() : null}>
        <Fixture />
      </NativeMessageActions.Provider>,
    );
    expect(rightClick(target)).toBe(true);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
