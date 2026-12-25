import { beforeEach, expect, it, vi } from 'vitest';
import { Harness, settle } from './composer-field-harness';
import { act, render, screen, waitFor } from '@testing-library/react';
import type { AssistantRuntime } from '@assistant-ui/react';
import { searchFiles } from '@/lib/api/files';
import { BotMentionProvider, type BotMention, type BotScope } from '../bot-mentions';
import { forgetBot } from '../bot-mention-memory';
import { fieldText, findField, pressKey, replaceText, setFieldMode, typeInto } from './composer-field-driver';

const FINCH: BotMention = { id: 'finch-id', name: 'Finch Design', shared: false };
const SCOPE: BotScope = { workerId: 'local', projectId: 'p' };
const QUESTION = 'Review the brief';

beforeEach(() => {
  forgetBot('thread-1');
  setFieldMode('textarea');
  vi.mocked(searchFiles).mockResolvedValue([]);
});

interface HomeProps {
  bots?: BotMention[];
  scope?: BotScope;
  provider?: boolean;
  draft?: string;
  onRuntime?: (runtime: AssistantRuntime) => void;
  onConsult?: () => Promise<void>;
  onNew?: () => void;
}

/** Home's composer. A remount gets the thread's draft text back, as the chat runtime keeps it. */
function mountHome({ bots = [FINCH], scope = SCOPE, provider = true, draft, onRuntime, onConsult, onNew }: HomeProps) {
  let restored = false;
  const restore = (runtime: AssistantRuntime) => {
    onRuntime?.(runtime);
    if (restored || draft === undefined) return;
    restored = true;
    runtime.thread.composer.setText(draft);
  };
  const harness = <Harness onNew={onNew} onRuntime={restore} />;
  return render(
    provider ? (
      <BotMentionProvider bots={bots} scope={scope} onConsult={onConsult ?? vi.fn()}>
        {harness}
      </BotMentionProvider>
    ) : (
      harness
    ),
  );
}

async function selectFinchAndAsk() {
  let home!: AssistantRuntime;
  const view = mountHome({
    onRuntime: (runtime) => {
      home = runtime;
    },
  });
  const field = await findField();
  act(() => field.focus());
  typeInto(field, '@Finch');
  await settle();
  pressKey(field, 'Enter');
  await screen.findByTestId('composer-chip-private-bot');
  typeInto(field, QUESTION);
  const draft = fieldText(field);
  // Switching threads clears the outgoing runtime before unmount.
  act(() => home.thread.composer.setText(''));
  await waitFor(() => expect(fieldText(field)).toBe(''));
  view.unmount();
  return draft;
}

async function expectHeld(onNew: () => void, onConsult: () => void) {
  const field = await findField();
  await settle();
  expect(screen.queryByTestId('composer-chip-private-bot')).toBeNull();
  pressKey(field, 'Enter');
  expect(await screen.findByRole('alert')).toHaveTextContent('Choose @Finch Design again');
  await settle();
  expect(fieldText(field)).toBe(`@Finch Design ${QUESTION}`);
  expect(onNew).not.toHaveBeenCalled();
  expect(onConsult).not.toHaveBeenCalled();
  return field;
}

it('restores the selected specialist after a remount and consults it, not the coordinator', async () => {
  const draft = await selectFinchAndAsk();
  const onConsult = vi.fn(async () => {});
  const onNew = vi.fn();
  mountHome({ draft, onConsult, onNew });
  const field = await findField();
  expect(await screen.findByTestId('composer-chip-private-bot')).toHaveTextContent('@Finch Design');
  pressKey(field, 'Enter');
  expect(onConsult).toHaveBeenCalledExactlyOnceWith(FINCH.id, QUESTION);
  await waitFor(() => expect(fieldText(field)).toBe(''));
  expect(onNew).not.toHaveBeenCalled();
});

it.each<[string, HomeProps]>([
  ['another bot with the same name', { bots: [{ ...FINCH, id: 'other-id' }] }],
  ['the bot now shared', { bots: [{ ...FINCH, shared: true }] }],
  ['another worker', { scope: { ...SCOPE, workerId: 'studio-mac' } }],
  ['another project', { scope: { ...SCOPE, projectId: 'q' } }],
  ['a directory without the bot', { bots: [] }],
])('keeps the question unsent after a remount with %s until the name is deleted', async (_, home) => {
  const draft = await selectFinchAndAsk();
  const onConsult = vi.fn(async () => {});
  const onNew = vi.fn();
  mountHome({ ...home, draft, onConsult, onNew });
  const field = await expectHeld(onNew, onConsult);

  replaceText(field, QUESTION);
  pressKey(field, 'Enter');
  await waitFor(() => expect(onNew).toHaveBeenCalledTimes(1));
  expect(onConsult).not.toHaveBeenCalled();
});

it('holds the question while the directory loads, then restores the specialist', async () => {
  const draft = await selectFinchAndAsk();
  const onConsult = vi.fn(async () => {});
  const onNew = vi.fn();
  const loading = mountHome({ provider: false, draft, onNew });
  await expectHeld(onNew, onConsult);
  loading.unmount();

  mountHome({ draft, onConsult, onNew });
  const field = await findField();
  await screen.findByTestId('composer-chip-private-bot');
  pressKey(field, 'Enter');
  expect(onConsult).toHaveBeenCalledExactlyOnceWith(FINCH.id, QUESTION);
  expect(onNew).not.toHaveBeenCalled();
});

it('does not turn a typed name into the specialist after the selected one was sent', async () => {
  const view = mountHome({ onConsult: async () => {} });
  let field = await findField();
  act(() => field.focus());
  typeInto(field, '@Finch');
  await settle();
  pressKey(field, 'Enter');
  typeInto(field, QUESTION);
  pressKey(field, 'Enter');
  await waitFor(() => expect(fieldText(field)).toBe(''));
  typeInto(field, `@Finch Design ${QUESTION}`);
  const draft = fieldText(field);
  view.unmount();

  const onConsult = vi.fn(async () => {});
  const onNew = vi.fn();
  mountHome({ draft, onConsult, onNew });
  field = await findField();
  await settle();
  expect(screen.queryByTestId('composer-chip-private-bot')).toBeNull();
  pressKey(field, 'Enter');
  await waitFor(() => expect(onNew).toHaveBeenCalledTimes(1));
  expect(onConsult).not.toHaveBeenCalled();
});
