/** The tag popover from the keyboard. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { TagRegistry } from '../tags/use-tag-registry';
import { TagPopover } from '../TagPopover';

const setTags = vi.fn(async () => undefined);
const registry = {
  tags: ['bug', 'docs'].map((name) => ({ name, color: 'blue', createdAt: '' })),
  create: vi.fn(async () => undefined),
} as unknown as TagRegistry;

const search = () => screen.getByTestId('sessions-tag-popover-search');
function openAndType(text: string) {
  render(
    <TagPopover
      open
      onClose={() => {}}
      chatId="chat-1"
      setTags={setTags}
      currentTags={['docs']}
      registry={registry}
      threads={[]}
      onCascade={() => {}}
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
