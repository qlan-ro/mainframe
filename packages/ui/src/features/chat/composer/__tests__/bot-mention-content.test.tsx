/** What else is in the message box when a question goes to a bot. */
import { beforeEach, expect, it, vi } from 'vitest';
import { Harness } from './composer-field-harness';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AssistantRuntime } from '@assistant-ui/react';
import { searchFiles } from '@/lib/api/files';
import { BotMentionProvider } from '../bot-mentions';
import { useDraftContent } from '../draft-content/draft-content-store';
import { fieldText, findField, pressKey, setFieldMode, typeInto } from './composer-field-driver';

const FINCH = { id: 'finch-id', name: 'Finch', shared: false };
const SCOPE = { workerId: 'local', projectId: 'p' };

beforeEach(() => {
  setFieldMode('textarea');
  vi.mocked(searchFiles).mockResolvedValue([]);
});

it('takes the quote and the file in the message box along to a bot on this worker, and only the question elsewhere', async () => {
  const onConsult = vi.fn(async () => {});
  let runtime!: AssistantRuntime;
  const tree = (worker?: string) => (
    <BotMentionProvider scope={SCOPE} bots={[{ ...FINCH, worker }]} onConsult={onConsult} takesContent>
      <Harness onRuntime={(value) => (runtime = value)} />
    </BotMentionProvider>
  );
  const view = render(tree('Studio Server'));
  const field = await findField();
  act(() => useDraftContent.getState().add('thread-1', [{ kind: 'quote', quote: 'Expired coupons work', note: '' }]));
  await act(async () => runtime.thread.composer.addAttachment(new File(['text'], 'brief.txt', { type: 'text/plain' })));
  act(() => field.focus());
  typeInto(field, '@Finch');
  await screen.findByTestId('composer-bot-item-finch-id');
  pressKey(field, 'Enter');
  await waitFor(() => expect(screen.queryByTestId('composer-bot-item-finch-id')).toBeNull());
  typeInto(field, 'Is this fixed?');
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Remove attachments, quotes');
  expect(onConsult).not.toHaveBeenCalled();

  view.rerender(tree());
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  await waitFor(() => expect(fieldText(field)).toBe(''));
  const brief = { name: 'brief.txt', mediaType: 'text/plain', data: btoa('text') };
  const question = '> Expired coupons work\n\nIs this fixed?';
  expect(onConsult).toHaveBeenCalledExactlyOnceWith(FINCH.id, question, undefined, undefined, [brief]);
  expect(useDraftContent.getState().byThread['thread-1'] ?? []).toEqual([]);
  expect(runtime.thread.composer.getState().attachments).toEqual([]);
});
