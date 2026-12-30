/** The tag popover from the keyboard. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useDeletes } from '../../undo-delete/pending';
import type { TagRegistry } from '../tags/use-tag-registry';
import { TagPopover } from '../TagPopover';

const setTags = vi.fn(async () => undefined);
const onClose = vi.fn();
const onCascade = vi.fn();
const registry = {
  workerId: 'local',
  tags: ['bug', 'docs', 'docs-fix'].map((name) => ({ name, color: 'blue', createdAt: '' })),
  create: vi.fn(async () => undefined),
  update: vi.fn(async () => undefined),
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

it('deletes a tag at once, and lets one of the same name start afresh', async () => {
  const request = vi.fn(async () => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', request);
  edit('delete');
  expect(useDeletes.getState().items).toMatchObject([{ kind: 'tag', worker: 'local', key: 'bug' }]);
  expect(onClose).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();

  fireEvent.change(search(), { target: { value: 'fix' } });
  fireEvent.contextMenu(screen.getByTestId('sessions-tag-toggle-docs-fix'));
  fireEvent.click(screen.getByTestId('sessions-tag-registry-rename'));
  const input = screen.getByTestId('sessions-tag-rename-input');
  fireEvent.change(input, { target: { value: 'bug' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  await waitFor(() => expect(registry.update).toHaveBeenCalledExactlyOnceWith('docs-fix', { rename: 'bug' }));
  expect(request.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(registry.update).mock.invocationCallOrder[0]!);
  expect(useDeletes.getState()).toEqual({ items: [], gone: new Set() });
  vi.unstubAllGlobals();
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
