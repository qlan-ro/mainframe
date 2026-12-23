import { beforeEach, expect, it, vi } from 'vitest';
import { Harness, settle } from './composer-field-harness';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AssistantRuntime } from '@assistant-ui/react';
import { $createNodeSelection, $getRoot, $getSelection, $setSelection } from 'lexical';
import { searchFiles } from '@/lib/api/files';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { BotMentionProvider, type BotMentionProviderProps } from '../bot-mentions';
import { useFileReferences } from '../../file-reference/file-reference-store';
import { editorOf, fieldText, findField, pressKey, setFieldMode, typeInto } from './composer-field-driver';

const FINCH = { id: 'finch-id', name: 'Finch', shared: false };
const SCOPE = { workerId: 'local', projectId: 'p' };

const reference = { id: 'brief', projectId: 'p', origin: 'worker', revision: 3 };
const loadDrafts = async () => [
  { ...reference, title: 'Brief', cloud: false },
  { ...reference, id: 'cloud', title: 'Published', cloud: true },
];

beforeEach(() => {
  setFieldMode('textarea');
  vi.mocked(searchFiles).mockResolvedValue([{ path: 'Finch', name: 'Finch', type: 'file', exact: true }]);
});

async function selectFinch(field: HTMLElement, by: 'keyboard' | 'click') {
  act(() => field.focus());
  typeInto(field, '@Finch');
  const bot = await screen.findByTestId('composer-bot-item-finch-id');
  if (by === 'click') fireEvent.click(bot);
  else pressKey(field, 'Enter');
  await waitFor(() => expect(screen.queryByTestId('composer-bot-item-finch-id')).toBeNull());
}

async function privateComposer(
  onConsult: BotMentionProviderProps['onConsult'],
  { running, drafts, cancelReview }: { running?: boolean; drafts?: boolean; cancelReview?: () => void } = {},
) {
  const onNew = vi.fn();
  render(
    <BotMentionProvider
      scope={SCOPE}
      bots={[FINCH]}
      onConsult={onConsult}
      loadDrafts={drafts ? loadDrafts : undefined}
      cancelReview={cancelReview}
    >
      <Harness running={running} onNew={onNew} />
    </BotMentionProvider>,
  );
  return { field: await findField(), onNew };
}

it('picks a private bot with Enter and sends one consult while a send is pending', async () => {
  let finishConsult!: () => void;
  const request = new Promise<void>((resolve) => {
    finishConsult = resolve;
  });
  const onConsult = vi.fn(() => request);
  const { field, onNew } = await privateComposer(onConsult, { running: true });
  await selectFinch(field, 'keyboard');
  expect(screen.getByTestId('composer-chip-private-bot')).toHaveTextContent('@Finch');
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Add a question');
  expect(onConsult).not.toHaveBeenCalled();

  typeInto(field, 'What is missing?');
  pressKey(field, 'Enter');
  pressKey(field, 'Enter');
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(onConsult).toHaveBeenCalledExactlyOnceWith(FINCH.id, 'What is missing?');
  expect(onNew).not.toHaveBeenCalled();

  await act(async () => finishConsult());
  await waitFor(() => expect(fieldText(field)).toBe(''));
  expect(screen.queryByTestId('composer-chip-private-bot')).toBeNull();
});

it('shows the shared audience and rejects an attached file while preserving the draft', async () => {
  const onConsult = vi.fn();
  const onNew = vi.fn();
  let runtime!: AssistantRuntime;
  render(
    <BotMentionProvider
      scope={SCOPE}
      bots={[{ ...FINCH, name: 'Finch Design', shared: true, worker: 'Studio Server' }]}
      onConsult={onConsult}
    >
      <Harness
        onNew={onNew}
        onRuntime={(value) => {
          runtime = value;
        }}
      />
    </BotMentionProvider>,
  );
  const field = await findField();
  act(() => field.focus());
  typeInto(field, '@Finch');
  const bot = await screen.findByTestId('composer-bot-item-finch-id');
  expect(bot).toHaveAccessibleName(/Shared bot.*Studio Server/);
  expect(await screen.findByTestId('composer-file-item-Finch')).toBeInTheDocument();
  fireEvent.click(bot);
  expect(await screen.findByTestId('composer-chip-shared-bot')).toHaveTextContent('Shared');
  expect(screen.getByText('Everyone with access to Studio Server can read this question and the reply.')).toBeVisible();

  typeInto(field, 'Review this brief');
  await act(async () => runtime.thread.composer.addAttachment(new File(['text'], 'brief.txt', { type: 'text/plain' })));
  const send = screen.getByRole('button', { name: 'Send' });
  fireEvent.click(send);
  expect(await screen.findByRole('alert')).toHaveTextContent('Remove attachments');
  expect(onConsult).not.toHaveBeenCalled();
  expect(screen.getByTestId('composer-attachment-tile')).toBeInTheDocument();

  fireEvent.click(screen.getByTestId('composer-attachment-remove'));
  await waitFor(() => expect(screen.queryByTestId('composer-attachment-tile')).toBeNull());
  fireEvent.click(send);
  expect(await screen.findByRole('alert')).toHaveTextContent('Choose a private bot');
  expect(fieldText(field)).toBe('@Finch Design Review this brief');
  expect(onConsult).not.toHaveBeenCalled();
  expect(onNew).not.toHaveBeenCalled();
});

it('blocks a stale audience and excludes more bot picks until the chip is removed', async () => {
  const onConsult = vi.fn();
  const onNew = vi.fn();
  const tree = (shared: boolean) => (
    <BotMentionProvider scope={SCOPE} bots={[{ ...FINCH, shared }]} onConsult={onConsult}>
      <Harness onNew={onNew} />
    </BotMentionProvider>
  );
  const { rerender } = render(tree(false));
  const field = await findField();
  await selectFinch(field, 'click');
  typeInto(field, '@Finch');
  expect(await screen.findByTestId('composer-file-item-Finch')).toBeInTheDocument();
  expect(screen.queryByTestId('composer-bot-item-finch-id')).toBeNull();
  pressKey(field, 'Escape');

  rerender(tree(true));
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('choose an available bot again');
  expect(onConsult).not.toHaveBeenCalled();
  expect(onNew).not.toHaveBeenCalled();
});

it('removes the selected bot with one Delete and sends the remaining question to the coordinator', async () => {
  const onConsult = vi.fn();
  const { field, onNew } = await privateComposer(onConsult, { drafts: true });
  await selectFinch(field, 'click');
  typeInto(field, 'Read the brief');
  fireEvent.keyDown(screen.getByTestId('consult-draft'), { key: 'Enter' });
  fireEvent.click(await screen.findByTestId('consult-draft-brief'));
  act(() => field.focus());
  act(() =>
    editorOf(field)!.update(
      () => {
        const chip = $getRoot().getFirstDescendant()!;
        const selection = $createNodeSelection();
        selection.add(chip.getKey());
        $setSelection(selection);
      },
      { discrete: true },
    ),
  );

  await act(async () => {
    pressKey(field, 'Delete');
  });
  expect(screen.queryByTestId('composer-chip-private-bot')).toBeNull();
  expect(screen.queryByTestId('consult-draft')).toBeNull();
  pressKey(field, 'Enter');
  await waitFor(() => expect(onNew).toHaveBeenCalledTimes(1));
  expect(onNew.mock.calls[0]![0].content[0].text.trim()).toBe('Read the brief');
  expect(onConsult).not.toHaveBeenCalled();
});

it('sends a typed bot name as an ordinary message', async () => {
  const onConsult = vi.fn();
  const { field, onNew } = await privateComposer(onConsult);
  act(() => field.focus());
  typeInto(field, '@Finch what is missing?');
  pressKey(field, 'Enter');
  await settle();
  expect(onNew).toHaveBeenCalledTimes(1);
  expect(onConsult).not.toHaveBeenCalled();
});

it('offers existing file choices outside coordinator Home', async () => {
  render(<Harness />);
  const field = await findField();
  act(() => field.focus());
  typeInto(field, '@Finch');
  expect(await screen.findByTestId('composer-file-item-Finch')).toBeInTheDocument();
  expect(screen.queryByTestId('composer-bot-item-finch-id')).toBeNull();
});

it('attaches only the selected revision, keeping it and the question through an explicit retry', async () => {
  const onConsult = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined);

  const { field } = await privateComposer(onConsult, { drafts: true });
  await selectFinch(field, 'click');
  typeInto(field, 'Review this brief');
  fireEvent.keyDown(screen.getByTestId('consult-draft'), { key: 'Enter' });
  expect(await screen.findByTestId('consult-draft-cloud')).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(screen.getByTestId('consult-draft-brief'));
  expect(screen.getByTestId('consult-draft')).toHaveTextContent('Brief · revision 3');
  expect(onConsult).not.toHaveBeenCalled();
  const send = screen.getByRole('button', { name: 'Send' });
  fireEvent.click(send);
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not send');
  expect(fieldText(field)).toBe('@Finch Review this brief');
  fireEvent.click(send);
  await waitFor(() => expect(fieldText(field)).toBe(''));
  expect(onConsult.mock.calls).toEqual([
    [FINCH.id, 'Review this brief', reference],
    [FINCH.id, 'Review this brief', reference],
  ]);
});

it('sends only the visible question to a shared specialist once without another approval', async () => {
  const onSharedConsult = vi.fn(async () => {});
  const privateSend = vi.fn();
  render(
    <BotMentionProvider
      scope={SCOPE}
      bots={[{ ...FINCH, shared: true, worker: 'Studio Server' }]}
      onConsult={privateSend}
      onSharedConsult={onSharedConsult}
      loadDrafts={loadDrafts}
    >
      <Harness onNew={privateSend} />
    </BotMentionProvider>,
  );
  const field = await findField();
  await selectFinch(field, 'keyboard');
  expect(screen.getByText('Everyone with access to Studio Server can read this question and the reply.')).toBeVisible();
  expect(screen.queryByTestId('consult-draft')).toBeNull();
  typeInto(field, 'Check this palette');
  pressKey(field, 'Enter');
  pressKey(field, 'Enter');
  expect(onSharedConsult).toHaveBeenCalledExactlyOnceWith(FINCH.id, 'Check this palette');
  expect(privateSend).not.toHaveBeenCalled();
  await waitFor(() => expect(fieldText(field)).toBe(''));
});

it('sends one chosen file with a private consult only, never to a shared bot', async () => {
  setActiveDaemon({ id: 'studio', kind: 'remote', label: 'Studio Server', baseUrl: 'https://w', token: 't' });
  const brief = { name: 'brief.md', text: 'Lauch on 20 January.' };
  useFileReferences.getState().choose('thread-1', { reference: brief, workerId: 'studio' });
  const onConsult = vi.fn(async () => {});
  const tree = (shared: boolean) => (
    <BotMentionProvider
      scope={SCOPE}
      bots={[{ ...FINCH, shared }]}
      onConsult={onConsult}
      onSharedConsult={onConsult}
      fileReferences
    >
      <Harness />
    </BotMentionProvider>
  );
  const view = render(tree(true));
  expect(screen.getByTestId('composer-file-reference')).toHaveTextContent('brief.md');
  let field = await findField();
  await selectFinch(field, 'keyboard');
  typeInto(field, 'Where is the typo?');
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('goes only to a private bot');
  expect(onConsult).not.toHaveBeenCalled();
  view.unmount();

  render(tree(false));
  field = await findField();
  await selectFinch(field, 'keyboard');
  typeInto(field, 'Where is the typo?');
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  await waitFor(() => expect(fieldText(field)).toBe(''));
  expect(onConsult).toHaveBeenCalledExactlyOnceWith(FINCH.id, 'Where is the typo?', undefined, brief);
  expect(screen.queryByTestId('composer-file-reference')).toBeNull();
  setActiveDaemon({ id: 'local', kind: 'local', label: 'Local', baseUrl: 'http://127.0.0.1:0', token: null });
});

it('cancels a pending checkout review when the question changes and keeps the new draft', async () => {
  let cancel!: () => void;
  const request = new Promise<void>((_, reject) => {
    cancel = () => reject(new Error('cancelled'));
  });
  const { field, onNew } = await privateComposer(() => request, { cancelReview: () => cancel() });
  await selectFinch(field, 'keyboard');
  typeInto(field, 'Build the app');
  pressKey(field, 'Enter');
  await screen.findByText('Sending bot consult…');
  typeInto(field, ' tomorrow');
  await waitFor(() => expect(screen.queryByText('Sending bot consult…')).toBeNull());
  expect(fieldText(field)).toContain('tomorrow');
  expect(onNew).not.toHaveBeenCalled();
});

/** Lexical focuses its field by placing the caret, which jsdom doesn't turn into DOM focus. */
const hasCaret = (field: HTMLElement) =>
  editorOf(field)!
    .getEditorState()
    .read(() => $getSelection() !== null);

it('keeps what is typed, and the field’s focus, when the project’s bots load late', async () => {
  const tree = (off: boolean) => (
    <BotMentionProvider
      scope={SCOPE}
      bots={[FINCH]}
      off={off}
      note="Only your question goes to the bot."
      onConsult={vi.fn()}
    >
      <Harness />
    </BotMentionProvider>
  );
  const { rerender } = render(tree(true));
  const before = await findField();
  act(() => before.focus());
  typeInto(before, 'Hello ');
  rerender(tree(false));
  await waitFor(() => expect(editorOf(screen.getByTestId('chat-composer-input'))).not.toBeNull());
  const field = await findField();
  await waitFor(() => expect(hasCaret(field)).toBe(true));
  expect(fieldText(field)).toBe('Hello ');
  await selectFinch(field, 'click');
  expect(screen.getByText('Only your question goes to the bot.')).toBeVisible();
});

it('leaves the focus where the person moved it when the project’s bots load late', async () => {
  const tree = (off: boolean) => (
    <BotMentionProvider scope={SCOPE} bots={[FINCH]} off={off} onConsult={vi.fn()}>
      <Harness />
    </BotMentionProvider>
  );
  const { rerender } = render(tree(true));
  await findField();
  act(() => screen.getByTestId('sidebar-row').focus());
  rerender(tree(false));
  await waitFor(() => expect(editorOf(screen.getByTestId('chat-composer-input'))).not.toBeNull());
  await settle();
  expect(hasCaret(screen.getByTestId('chat-composer-input'))).toBe(false);
  expect(screen.getByTestId('sidebar-row')).toHaveFocus();
});
