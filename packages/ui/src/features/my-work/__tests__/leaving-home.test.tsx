/** The person leaves Home while a message to a coordinator is on its way. */
// First, so the modules below load with the mocks it sets.
import {
  aui,
  flush,
  LOCAL,
  mount,
  openDraft,
  prompt,
  promptRequests,
  refusal,
  switchTo,
  text,
  toast,
  type,
} from '../../sessions/runtime/__tests__/sessions-runtime-fixture';
import { beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { useAuiState } from '@assistant-ui/react';
import { create } from 'zustand';
import { PromptConnectionLost } from '@qlan-ro/mainframe-client-core';
import { getChat, listChats } from '@/lib/api/chats';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { daemonWs } from '@/lib/daemon/ws-client';
import { findField, replaceText, typeInto } from '../../chat/composer/__tests__/composer-field-driver';
import { Composer } from '../../chat/composer/Composer';
import { hasStash } from '../../chat/runtime/draft-stash';
import { useDirectory } from '../../projects/bot-listings';
import { useExchangeAnchors } from '../../projects/consults/exchange-anchors';
import { chatControllerRegistry } from '../../sessions/runtime/chat-controller-registry';
import { useOffloadRelease } from '../../sessions/runtime/use-offload-release';
import { leaveWorker } from '../../sessions/new-thread/draft-carry';
import { CoordinatorMentions } from '../coordinators/CoordinatorMentions';

const directory = { bots: [{ id: 'lead', name: 'Coordinator', coordinator: true, chatId: 'coord' }] };
vi.mock('@/lib/api/files', () => ({ searchFiles: async () => [], getSessionFiles: async () => [] }));
vi.mock('@/lib/api/project-bots', () => ({
  projectBots: { list: async () => directory, open: async () => ({ id: 'coord' }) },
}));
const projects = [{ id: 'n', name: 'northwind' }];
vi.mock('../../sessions/use-projects', () => ({ useProjects: () => ({ projects }) }));

const chat = (id: string, noProject = false) =>
  ({ id, projectId: 'n', adapterId: 'claude', title: id, status: 'active', noProject }) as never;

/** Tasks, Automations and Settings take the place of the chat column. */
const useTasks = create(() => ({ open: false }));

function Column() {
  useOffloadRelease();
  const id = useAuiState((s) => s.threadListItem?.remoteId ?? s.threads.mainThreadId);
  if (useTasks((s) => s.open)) return null;
  if (id !== 'home') return <Composer key={id} />;
  return (
    <CoordinatorMentions key={id} conversation="home">
      <Composer />
    </CoordinatorMentions>
  );
}

beforeEach(() => {
  vi.spyOn(daemonWs, 'onEvent');
  vi.mocked(listChats).mockResolvedValue([chat('home', true), chat('other'), chat('coord')]);
  vi.mocked(getChat).mockImplementation(async (_port, id) => chat(id, id === 'home'));
  useExchangeAnchors.setState({ bySession: {} });
  useTasks.setState({ open: false });
  useDirectory.setState({ entries: new Map([['n', { loading: false, data: directory as never }]]) });
});

const press = () => fireEvent.click(screen.getByTestId('chat-composer-send'));
const linesInHome = () => Object.values(useExchangeAnchors.getState().bySession).flatMap(Object.keys);

const unloadHome = () => {
  for (const [listener] of vi.mocked(daemonWs.onEvent).mock.calls) listener({ type: 'chat.offloaded', chatId: 'home' });
};

async function writeInHome(question: string) {
  const field = await findField();
  act(() => field.focus());
  typeInto(field, '@north');
  fireEvent.click(await screen.findByTestId('composer-bot-item-n'));
  typeInto(field, question);
}

/** Writes to the coordinator in Home and sends it. */
async function sendInHome(question: string) {
  mount(<Column />);
  await flush();
  await switchTo('home');
  await writeInHome(question);
  press();
}

/** Sends it and goes to another chat. Answers with how the worker replies. */
async function sendAndLeave(question: string, beforeLeaving = () => {}) {
  let answer!: { insert: (id: string) => Promise<void>; refuse: (error: unknown) => Promise<void> };
  prompt.mockImplementationOnce(
    () =>
      new Promise((resolve, reject) => {
        const settle = async (reply: () => void) => {
          await act(async () => reply());
          await flush();
          await flush();
        };
        answer = {
          insert: (messageId) => settle(() => resolve({ messageId })),
          refuse: (e) => settle(() => reject(e)),
        };
      }),
  );
  await sendInHome(question);
  await waitFor(() => expect(answer).toBeDefined());
  beforeLeaving();
  await switchTo('other');
  return answer;
}

it('empties Home’s own box once the message is there, and leaves the one on screen alone', async () => {
  const answer = await sendAndLeave('Is this right?');
  await type('For another chat');
  await answer.insert('m1');
  expect(linesInHome()).toHaveLength(1);
  expect(text()).toBe('For another chat');
  await switchTo('home');
  expect(text()).toBe('');
  expect(toast.error).not.toHaveBeenCalled();
});

const never = () => new Promise<never>(() => {});
it.each<[string, () => void, () => void]>([
  ['loaded again', () => {}, () => {}],
  ['still loading', () => vi.mocked(getChat).mockImplementation(never), () => {}],
  ['gone', () => {}, () => chatControllerRegistry.dispose('home')],
])('empties the box of a Home the worker unloaded, its chat %s, and sends once', async (_, before, after) => {
  const answer = await sendAndLeave('Is it still right?', () => {
    before();
    unloadHome();
  });
  after();
  expect(hasStash('home')).toBe(true);
  await answer.insert('m1');
  expect(hasStash('home')).toBe(false);
  await switchTo('home');
  expect(text()).toBe('');
  expect(linesInHome()).toHaveLength(1);
  expect(promptRequests()).toHaveLength(1);
});

it('keeps what was changed in Home after the worker unloaded it', async () => {
  const answer = await sendAndLeave('Is that still right?', unloadHome);
  await switchTo('home');
  await type('Something new');
  unloadHome();
  await switchTo('other');
  expect(hasStash('home')).toBe(true);
  await answer.insert('m1');
  await switchTo('home');
  expect(text()).toBe('Something new');
});

it('keeps what was changed in Home since', async () => {
  const answer = await sendAndLeave('Is that right?');
  await switchTo('home');
  await type('Something new');
  await switchTo('other');
  await answer.insert('m1');
  await switchTo('home');
  expect(text()).toBe('Something new');
});

it('sends once when Send is pressed again in Home meanwhile', async () => {
  const answer = await sendAndLeave('Is it right?');
  await switchTo('home');
  press();
  await flush();
  await answer.insert('m1');
  await waitFor(() => expect(text()).toBe(''));
  expect(promptRequests()).toHaveLength(1);
  expect(linesInHome()).toHaveLength(1);
});

it.each([
  ['', undefined],
  [' after the worker unloaded Home', unloadHome],
])('says the message failed wherever the person is, and sends it again under the same key%s', async (_, unload) => {
  const answer = await sendAndLeave('Was this right?', unload);
  await answer.refuse(refusal('Claude is no longer signed in.'));
  expect(toast.error).toHaveBeenCalledExactlyOnceWith('Your message wasn’t sent', {
    description: expect.stringContaining('Claude is no longer signed in.'),
  });
  await switchTo('home');
  expect(text()).toBe('@northwind Coordinator Was this right?');
  press();
  await waitFor(() => expect(text()).toBe(''));
  const [first, second] = promptRequests();
  expect(second?.idempotencyKey).toBe(first?.idempotencyKey);
});

it.each([
  ['was lost', (answer: Awaited<ReturnType<typeof sendAndLeave>>) => answer.refuse(new PromptConnectionLost())],
  ['got through unseen', (answer: Awaited<ReturnType<typeof sendAndLeave>>) => answer.insert('m1')],
])('claims nothing in Home when the worker was switched and the message %s', async (how, settle) => {
  const answer = await sendAndLeave(`Right, ${how}?`);
  act(() => setActiveDaemon({ ...LOCAL, id: 'studio', label: 'Studio', kind: 'remote' }));
  await settle(answer);
  expect(linesInHome()).toEqual([]);
  expect(toast.error).toHaveBeenCalledExactlyOnceWith('Your message wasn’t sent', expect.anything());
});

async function switchWorker(worker: typeof LOCAL) {
  act(() => {
    leaveWorker(worker.id);
    chatControllerRegistry.disposeAll();
    setActiveDaemon(worker);
  });
  cleanup();
  mount(<Column />);
  await flush();
}
const showTasks = (open: boolean) => act(async () => useTasks.setState({ open }));
const returnHome = () => switchTo('home');

it.each<[string, () => Promise<unknown>, () => Promise<unknown>]>([
  ['another chat', () => switchTo('other'), returnHome],
  ['a new session', openDraft, returnHome],
  ['a project’s page', () => switchTo('coord'), returnHome],
  ['Tasks', () => showTasks(true), () => showTasks(false)],
  [
    'another worker',
    () => switchWorker({ ...LOCAL, id: 'studio', label: 'Studio', kind: 'remote' }),
    async () => {
      await switchWorker(LOCAL);
      await returnHome();
    },
  ],
  [
    'another chat once the worker unloaded Home',
    async () => {
      act(unloadHome);
      await switchTo('other');
    },
    returnHome,
  ],
  [
    'another chat while the worker unloads Home',
    async () => {
      await act(async () => {
        const switched = aui().threads.switchToThread('other');
        unloadHome();
        await switched;
        unloadHome();
      });
      await flush();
    },
    returnHome,
  ],
  [
    'another chat before the worker unloads Home, still loading on return',
    async () => {
      await switchTo('other');
      act(unloadHome);
      vi.mocked(getChat).mockImplementation((_port, id) => (id === 'home' ? never() : Promise.resolve(chat(id))));
    },
    returnHome,
  ],
])('sends an unconfirmed message again under the same key after a visit to %s', async (place, leave, comeBack) => {
  prompt.mockRejectedValueOnce(new PromptConnectionLost());
  await sendInHome(`Did you get this before ${place}?`);
  expect(await screen.findByRole('alert')).toHaveTextContent('connection to Mainframe was lost');
  const draft = text();
  await leave();
  await comeBack();
  await waitFor(() => expect(text()).toBe(draft));
  press();
  await waitFor(() => expect(promptRequests()).toHaveLength(2));
  const [first, second] = promptRequests();
  expect(second?.idempotencyKey).toBe(first?.idempotencyKey);
  await waitFor(() => expect(text()).toBe(''));
});

it('sends the same words as another message once the box was emptied by hand after a visit elsewhere', async () => {
  prompt.mockRejectedValueOnce(new PromptConnectionLost());
  await sendInHome('And this?');
  await screen.findByRole('alert');
  await switchTo('other');
  await returnHome();
  replaceText(await findField(), '');
  await writeInHome('And this?');
  press();
  await waitFor(() => expect(promptRequests()).toHaveLength(2));
  const [first, second] = promptRequests();
  expect(second?.idempotencyKey).not.toBe(first?.idempotencyKey);
});
