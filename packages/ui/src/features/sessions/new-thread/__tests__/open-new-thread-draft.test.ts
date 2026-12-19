/**
 * The order-sensitive new-thread sequence: clear the filter, remember where to
 * return, reset the slot, switch, wait for the new draft, initialize, prefill.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { isNewThreadSwitchPending, useNewThreadSwitchPending } from '../new-thread-switch-pending';
import { openNewThreadDraft, type OpenNewThreadDraftArgs, type OpenNewThreadDraftDeps } from '../open-new-thread-draft';

type Slot = ReturnType<OpenNewThreadDraftDeps['runtimeThreads']['getState']>;
const draft = (id: string): Slot => ({ newThreadId: id, mainThreadId: id });
const IN_CHAT: Slot = { newThreadId: undefined, mainThreadId: 'chat-1' };

let slot: Slot;
/** What the sequence did, in order; a trailing `…` is a step taken while the switch is claimed. */
let steps: string[];
const step = (name: string) => void steps.push(`${name}${isNewThreadSwitchPending() ? '…' : ''}`);

function open(
  args: Partial<OpenNewThreadDraftArgs> = {},
  { scope = [], ...deps }: { scope?: string[] } & Partial<OpenNewThreadDraftDeps> = {},
) {
  return openNewThreadDraft(
    { projectId: 'proj-a', ...args },
    {
      filterProjectIds: new Set(scope),
      clearProjectFilter: () => step('clear filter'),
      runtimeThreads: {
        getState: () => slot,
        switchToNewThread: async () => {
          step('switch');
          slot = draft('new');
        },
      },
      setReturnTarget: (id) => step(`return to ${id}`),
      resetNewThreadDraft: (id) => step(`reset ${id}`),
      initializeDraft: async (init) => step(`initialize ${Object.values(init).join(' ')}`),
      setText: (text) => step(`text ${text}`),
      mfToastError: (title, { description }) => step(`error ${title}: ${description}`),
      ...deps,
    },
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  useNewThreadSwitchPending.setState({ count: 0 });
  slot = IN_CHAT;
  steps = [];
});
afterEach(() => {
  expect(isNewThreadSwitchPending()).toBe(false);
  vi.useRealTimers();
});

it('switches from a chat under a claim, then initializes the new draft and prefills it', async () => {
  await open({ adapterId: 'codex', prefill: '> not a marker' });
  expect(steps).toEqual([
    'return to chat-1',
    'reset null',
    'switch…',
    'initialize new proj-a codex',
    'text > not a marker',
  ]);
});

it('resets an abandoned draft, and keeps the return target it was opened with', async () => {
  slot = draft('old');
  await open();
  expect(steps).toEqual(['reset old', 'switch…', 'initialize new proj-a ']);
});

it.each([
  ['clears a scope without the project', ['proj-old'], true],
  ['keeps a scope with the project', ['proj-a'], false],
  ['has nothing to clear without a scope', [], false],
])('%s', async (_what, scope, clears) => {
  await open({}, { scope });
  expect(steps.includes('clear filter')).toBe(clears);
});

it('waits for a draft that shows up a moment after the switch', async () => {
  const switchToNewThread = () => {
    slot = { newThreadId: null, mainThreadId: null };
    setTimeout(() => (slot = draft('new')), 10);
  };
  const opened = open({ prefill: 'hello' }, { runtimeThreads: { getState: () => slot, switchToNewThread } });
  await vi.advanceTimersByTimeAsync(32);
  await opened;
  expect(steps.slice(2)).toEqual(['initialize new proj-a ', 'text hello']);
});

it('says so when the draft never shows up', async () => {
  const opened = open({ prefill: 'hello' }, { runtimeThreads: { getState: () => slot, switchToNewThread: () => {} } });
  expect(isNewThreadSwitchPending()).toBe(true);
  await vi.advanceTimersByTimeAsync(1100);
  await opened;
  expect(steps.slice(2)).toEqual([
    'error Couldn’t open a new session: The new session never became active. Try again.',
  ]);
});

it('releases the claim when the switch itself fails', async () => {
  const switchToNewThread = () => Promise.reject(new Error('switch blew up'));
  await expect(open({}, { runtimeThreads: { getState: () => slot, switchToNewThread } })).rejects.toThrow('blew up');
});

it('opens an unpicked draft without clearing the filter or initializing', async () => {
  await open({ projectId: undefined, prefill: 'ignored' }, { scope: ['proj-old'] });
  expect(steps).toEqual(['return to chat-1', 'reset null', 'switch…']);
});

it('says why the draft could not be initialized, and does not prefill it', async () => {
  await open({ prefill: 'hello' }, { initializeDraft: () => Promise.reject(new Error('boom')) });
  expect(steps.slice(3)).toEqual(['error Couldn’t initialize session: boom']);
});
