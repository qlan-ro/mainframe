import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { TabFrame } from '@/features/workspace-tab/TabFrame';
import { EDITOR_COMMENT, EditorFind } from '../EditorFind';
import { CmDiffEditorWithComments } from '../inline-comments/CmDiffEditorWithComments';

vi.mock('@assistant-ui/react', async (orig) => ({
  ...(await orig<object>()),
  useAuiState: (select: (state: unknown) => unknown) => select({ threadListItem: { id: 'test' } }),
}));

const side = (name: 'a' | 'b') => document.querySelector<HTMLElement>(`.cm-merge-${name}`)!;

beforeEach(() => {
  render(
    <TabFrame tools={<EditorFind />} comment={EDITOR_COMMENT} facts={[]}>
      <CmDiffEditorWithComments
        original="old line"
        modified="new line"
        path="a.ts"
        filePath="a.ts"
        language="typescript"
        readOnly
      />
    </TabFrame>,
    { wrapper: TooltipProvider },
  );
});

it('opens the note on a pressed line of the new side, and waits when the old side is pressed', async () => {
  const comment = screen.getByRole('button', { name: 'Comment' });
  fireEvent.click(comment, { detail: 1 });
  fireEvent.click(side('a').querySelector('.cm-line')!);
  expect(comment).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(side('b').querySelector('.cm-line')!);
  expect(await screen.findByRole('textbox', { name: 'Note on Line 1' })).toBeVisible();
  expect(comment).toHaveAttribute('aria-pressed', 'false');
});

it('searches the new side', async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Find' }));
  await waitFor(() => expect(side('b').querySelector('.cm-search')).toBeInTheDocument());
  expect(side('a').querySelector('.cm-search')).toBeNull();
});
