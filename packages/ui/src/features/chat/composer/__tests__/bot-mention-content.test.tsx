/** What else is in the message box when a question goes to a bot. */
import { useState } from 'react';
import { beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { Harness, toolbar } from './composer-field-harness';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AssistantRuntime } from '@assistant-ui/react';
import { searchFiles } from '@/lib/api/files';
import { BotMentionProvider } from '../bot-mentions';
import { PickedNote, pickTarget } from '../draft-content/PickedNote';
import { useDraftContent } from '../draft-content/draft-content-store';
import { taskId } from '../draft-content/compose-message';
import { handoffDraft, takeStash } from '../../runtime/draft-stash';
import { clearDraftConfig, setDraftConfig } from '@/features/sessions/runtime/draft-config';
import { fieldText, findField, pressKey, setFieldMode, typeInto } from './composer-field-driver';

const FINCH = { id: 'finch-id', name: 'Finch', shared: false, face: 'dash' } as const;
const SCOPE = { workerId: 'local', projectId: 'p' };

const TASK = { title: 'Fix the coupon', prompt: 'Expired coupons still work at checkout.' };

beforeEach(() => {
  clearDraftConfig('thread-1');
  useDraftContent.setState({ byThread: {} });
  takeStash('thread-1');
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

async function askFinch(onConsult: () => Promise<void>) {
  render(
    <BotMentionProvider scope={SCOPE} bots={[FINCH]} onConsult={onConsult} takesContent>
      <Harness />
    </BotMentionProvider>,
  );
  const field = await findField();
  act(() => field.focus());
  typeInto(field, '@Finch');
  await screen.findByTestId('composer-bot-item-finch-id');
  pressKey(field, 'Enter');
  await waitFor(() => expect(screen.queryByTestId('composer-bot-item-finch-id')).toBeNull());
  typeInto(field, 'Worth doing?');
}
const send = () => fireEvent.click(screen.getByRole('button', { name: 'Send' }));

it('takes the task and its note along', async () => {
  setDraftConfig('thread-1', { projectId: 'p', adapterId: 'claude', task: TASK });
  const target = { on: 'task', id: taskId(TASK), name: TASK.title } as const;
  useDraftContent.getState().noteOn('thread-1', target, 'Only for guests');
  const onConsult = vi.fn(async () => {});
  await askFinch(onConsult);
  send();
  const asked = `Worth doing?\n\n**Notes**\n\n- Task \`${TASK.title}\`: Only for guests\n\n${TASK.prompt}`;
  await waitFor(() => expect(onConsult).toHaveBeenCalledExactlyOnceWith(FINCH.id, asked));
});

it('asks nothing while a file of the draft is missing', async () => {
  const onConsult = vi.fn(async () => {});
  await askFinch(onConsult);
  act(() => handoffDraft('thread-1', { text: '', attachments: [], incomplete: true }));
  send();
  expect(await screen.findByRole('alert')).toHaveTextContent('One of the files couldn’t be read');
  expect(onConsult).not.toHaveBeenCalled();
});

function OpenPick() {
  const [open, setOpen] = useState(true);
  const picked = {
    item: { kind: 'quote', quote: 'Total: 40', note: '' } as const,
    place: 'Output',
    at: { x: 0, y: 0, w: 1, h: 1 },
    target: pickTarget('thread-1'),
  };
  return open && <PickedNote picked={picked} close={() => setOpen(false)} />;
}

it('takes along what was picked while its note is still open', async () => {
  const onConsult = vi.fn(async () => {});
  toolbar.menus = <OpenPick />;
  onTestFinished(() => void (toolbar.menus = null));
  await askFinch(onConsult);
  fireEvent.change(screen.getByTestId('picked-note-input'), { target: { value: 'Off by two' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send', hidden: true }));
  await waitFor(() => expect(onConsult).toHaveBeenCalledOnce());
  expect(onConsult).toHaveBeenCalledWith(FINCH.id, expect.stringMatching(/Total: 40[^]*Off by two/));
  expect(screen.queryByTestId('picked-note-input')).toBeNull();
});
