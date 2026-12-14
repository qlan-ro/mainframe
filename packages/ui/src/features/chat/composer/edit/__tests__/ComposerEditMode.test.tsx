/** Editing a queued message in the composer's place, in the textarea and the chip field alike. */
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  FIELD_MODES,
  RuntimeShell,
  chipsIn,
  fieldText,
  findField,
  isReadOnly,
  replaceText,
  setFieldMode,
} from '../../__tests__/composer-field-driver';

vi.mock('../../../runtime/chat-extras', () => ({
  useChatExtras: () => undefined,
}));

vi.mock('../../config-toolbar/ComposerToolbar', () => ({
  ComposerToolbar: () => null,
}));

vi.mock('../../send/use-stop', () => ({ useComposerStop: () => ({ running: true }) }));

vi.mock('../../send/SendControls', () => ({
  StopShortcut: ({ stop }: { stop: { running: boolean } }) => (
    <span data-testid="stop-shortcut" data-running={stop.running} />
  ),
}));

import { ApiRequestError } from '@/lib/api/http';
import { ComposerEditMode } from '../ComposerEditMode';
import { ComposerEditProvider, useComposerEdit, type QueuedEdit } from '../composer-edit-context';

const EDIT: QueuedEdit = { messageId: 'm1', content: 'hello' };

it('shows no Stop beside its message but keeps ⌘., and says when the message will go', () => {
  const { rerender } = render(<ComposerEditMode edit={EDIT} onDone={vi.fn()} />);
  expect(screen.queryByTestId('chat-composer-cancel')).not.toBeInTheDocument();
  expect(screen.getByTestId('stop-shortcut')).toHaveAttribute('data-running', 'true');
  expect(screen.getByTestId('chat-composer-edit')).toHaveTextContent('stays queued until the run finishes');

  rerender(<ComposerEditMode edit={{ ...EDIT, save: vi.fn() }} onDone={vi.fn()} />);
  expect(screen.getByTestId('chat-composer-edit')).toHaveTextContent('not sent until you send it');
  expect(screen.getByTestId('chat-composer-edit')).not.toHaveTextContent('stays queued');
});

const CAPTURES = '\0__MF_SANDBOX_CAPTURE__\n> **Preview captures**\n> - `element1` — selector `.a`';
const REFERENCE_INSIDE = '/review\n\nReferenced session @session[Q]: /x\n\nmore';

// The field itself: run against the textarea and the chip editor alike.
describe.each(FIELD_MODES)('ComposerEditMode field (%s)', (mode) => {
  beforeEach(() => setFieldMode(mode));
  afterEach(() => setFieldMode('textarea'));

  it('shows the tokens of the queued text as chips only in the chip field, and the text is unchanged', async () => {
    const { container } = render(
      <RuntimeShell>
        <ComposerEditMode edit={{ messageId: 'm1', content: '/review look at @src/a.ts' }} onDone={vi.fn()} />
      </RuntimeShell>,
    );
    const input = await findField('chat-composer-edit-input');

    expect(fieldText(input)).toBe('/review look at @src/a.ts');
    expect(chipsIn(container)).toEqual(mode === 'chips' ? ['/review', '@src/a.ts'] : []);
  });

  it.each([
    ['hides a leading block and puts it back', `${CAPTURES}\n\nFix it`, 'Fix it', `${CAPTURES}\n\nedited`],
    ['keeps a block whole that had no text yet', CAPTURES, '', `${CAPTURES}\n\nedited`],
    ['shows a block that sits inside the text', REFERENCE_INSIDE, REFERENCE_INSIDE, 'edited'],
  ])('%s, and saves only a change', async (_name, content, shown, saved) => {
    const save = vi.fn().mockResolvedValue(undefined);
    const onDone = vi.fn();
    render(
      <RuntimeShell>
        <ComposerEditMode edit={{ messageId: 'm1', content, save }} onDone={onDone} />
      </RuntimeShell>,
    );
    const input = await findField('chat-composer-edit-input');
    const commit = () => fireEvent.keyDown(input, { key: 'Enter', metaKey: true });
    expect(fieldText(input)).toBe(shown);
    commit();
    expect(save).not.toHaveBeenCalled();
    expect(onDone).toHaveBeenCalledOnce();

    replaceText(input, 'edited');
    commit();
    expect(save).toHaveBeenCalledExactlyOnceWith(saved);
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(2));
  });

  it('drops the queued edit on a thread switch without saving or altering either draft', async () => {
    const save = vi.fn();
    function Panel({ draft }: { draft: string }) {
      const { editing, startEdit, cancelEdit } = useComposerEdit();
      return editing ? (
        <ComposerEditMode edit={editing} onDone={cancelEdit} />
      ) : (
        <button onClick={() => startEdit({ ...EDIT, save })}>{draft}</button>
      );
    }
    const view = (scope: string, draft: string) => (
      <RuntimeShell>
        <ComposerEditProvider scope={scope}>
          <Panel draft={draft} />
        </ComposerEditProvider>
      </RuntimeShell>
    );
    const { rerender } = render(view('original', 'original draft'));
    fireEvent.click(screen.getByText('original draft'));
    replaceText(await findField('chat-composer-edit-input'), 'unsaved queue edit');
    rerender(view('next', 'next draft'));
    expect(screen.getByText('next draft')).toBeInTheDocument();
    expect(screen.queryByTestId('chat-composer-edit-save')).toBeNull();
    rerender(view('original', 'original draft'));
    expect(screen.getByText('original draft')).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
  });

  it('keeps the replacement text when the row disappeared before save', async () => {
    const onDone = vi.fn();
    const save = vi.fn().mockRejectedValue(new ApiRequestError('Conflict', [], 409, 'queued_message_gone'));
    render(
      <RuntimeShell>
        <ComposerEditMode edit={{ ...EDIT, save }} onDone={onDone} />
      </RuntimeShell>,
    );
    replaceText(await findField('chat-composer-edit-input'), 'replacement');
    fireEvent.click(screen.getByTestId('chat-composer-edit-save'));
    await screen.findByText('This message was already sent. Your edit is still in the composer.');
    expect(fieldText(screen.getByTestId('chat-composer-edit-input'))).toBe('replacement');
    expect(onDone).not.toHaveBeenCalled();
  });

  it('keeps the latest input on conflict and locks the editor through recovery', async () => {
    let rejectSave!: (reason: Error) => void;
    let finishRecovery!: () => void;
    const patch = new Promise<void>((_, reject) => {
      rejectSave = reject;
    });
    const recovery = new Promise<void>((resolve) => {
      finishRecovery = resolve;
    });
    const save = vi.fn(() => patch);
    const recover = vi.fn(() => recovery);
    const onDone = vi.fn();
    render(
      <RuntimeShell>
        <ComposerEditMode edit={{ ...EDIT, save, recover }} onDone={onDone} />
      </RuntimeShell>,
    );
    const input = await findField('chat-composer-edit-input');
    const saveButton = screen.getByTestId('chat-composer-edit-save');
    replaceText(input, 'replacement');
    fireEvent.click(saveButton);

    expect(isReadOnly(input)).toBe(true);
    expect(saveButton).toHaveTextContent('Saving…');
    expect(screen.getByTestId('chat-composer-edit-cancel')).toBeDisabled();
    fireEvent.keyDown(input, { key: 'Escape' });

    // Deliver an input event directly to model an update racing the read-only render.
    replaceText(input, 'replacement with more text');
    rejectSave(new ApiRequestError('Conflict', [], 409, 'queued_message_gone'));
    await waitFor(() => expect(recover).toHaveBeenCalledExactlyOnceWith('replacement with more text'));
    expect(isReadOnly(input)).toBe(true);
    expect(onDone).not.toHaveBeenCalled();

    finishRecovery();
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
  });
});
