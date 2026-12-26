/** The tag popover from the keyboard. */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { ConfirmDialogHost } from '@/components/overlays/ConfirmDialogHost';
import type { TagRegistry } from '../tags/use-tag-registry';
import { TagPopover } from '../TagPopover';

const setTags = vi.fn(async () => undefined);
const onClose = vi.fn();
const onCascade = vi.fn();
const registry = {
  tags: ['bug', 'docs'].map((name) => ({ name, color: 'blue', createdAt: '' })),
  create: vi.fn(async () => undefined),
  update: vi.fn(async () => undefined),
  remove: vi.fn(async () => undefined),
} as unknown as TagRegistry;

const search = () => screen.getByTestId('sessions-tag-popover-search');
function openAndType(text: string) {
  render(
    <TagPopover
      open
      onClose={onClose}
      chatId="chat-1"
      setTags={setTags}
      currentTags={['docs']}
      registry={registry}
      threads={[{ id: 'chat-1', custom: { tags: ['bug'] } }]}
      onCascade={onCascade}
      anchorRect={{ left: 0, bottom: 0, width: 0 } as DOMRect}
    />,
  );
  fireEvent.change(search(), { target: { value: text } });
}

beforeEach(() => {
  vi.clearAllMocks();
});

it.each<[string, string, string[], string]>([
  ['applies the highlighted tag', 'bu', [], 'bug'],
  ['creates a tag that nothing matches', 'ui', ['ui'], 'ui'],
])('Enter %s', async (_what, typed, created, applied) => {
  openAndType(typed);
  fireEvent.keyDown(search(), { key: 'Enter' });
  await waitFor(() => expect(setTags.mock.calls).toEqual([['chat-1', ['docs', applied]]]));
  expect(vi.mocked(registry.create).mock.calls.map(([name]) => name)).toEqual(created);
});

function edit(action: string) {
  openAndType('bu');
  fireEvent.contextMenu(screen.getByTestId('sessions-tag-toggle-bug'));
  fireEvent.click(screen.getByTestId(`sessions-tag-registry-${action}`));
}

it.each([
  ['a rename', 'rename', 'sessions-tag-rename-input'],
  ['a color change', 'recolor', 'sessions-tag-recolor-panel'],
])('Escape cancels %s alone, and the next one closes the menu', (_what, action, editor) => {
  const pressEscape = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
  edit(action);
  expect(screen.getByTestId(editor)).toBeInTheDocument();

  pressEscape();
  expect(screen.queryByTestId(editor)).toBeNull();
  expect(search()).toHaveValue('bu');
  expect(registry.update).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();

  pressEscape();
  expect(onClose).toHaveBeenCalledOnce();
});

it('keeps the delete question open with the reason when it fails, and re-tags sessions once it works', async () => {
  vi.mocked(registry.remove).mockRejectedValueOnce(new Error('The worker didn’t answer'));
  render(<ConfirmDialogHost />);
  edit('delete');
  const question = within(await screen.findByRole('alertdialog', { name: 'Delete this tag?' }));
  fireEvent.click(question.getByRole('button', { name: 'Delete tag' }));
  expect(await question.findByRole('alert')).toHaveTextContent('The worker didn’t answer');

  fireEvent.click(question.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(onCascade).toHaveBeenCalledExactlyOnceWith([{ id: 'chat-1', newTags: [] }]);
  expect(onClose).not.toHaveBeenCalled();
});

it('saves a rename when a right-click outside closes the menu', async () => {
  edit('rename');
  const input = screen.getByTestId('sessions-tag-rename-input');
  fireEvent.change(input, { target: { value: 'defect' } });
  await waitFor(() => {
    fireEvent.pointerDown(document.body, { button: 2 });
    expect(onClose).toHaveBeenCalled();
  });
  // The menu is still on screen, closing, when the input loses focus.
  fireEvent.blur(input);
  await waitFor(() => expect(registry.update).toHaveBeenCalledExactlyOnceWith('bug', { rename: 'defect' }));
});
