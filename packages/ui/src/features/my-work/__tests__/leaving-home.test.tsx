/** The person leaves Home while a message to a coordinator is on its way. */
// First, so the modules below load with the mocks it sets.
import {
  flush,
  LOCAL,
  mount,
  prompt,
  promptRequests,
  refusal,
  switchTo,
  text,
  toast,
  type,
} from '../../sessions/runtime/__tests__/sessions-runtime-fixture';
import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { useAuiState } from '@assistant-ui/react';
import { PromptConnectionLost } from '@qlan-ro/mainframe-client-core';
import { getChat, listChats } from '@/lib/api/chats';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { daemonWs } from '@/lib/daemon/ws-client';
import { findField, typeInto } from '../../chat/composer/__tests__/composer-field-driver';
import { Composer } from '../../chat/composer/Composer';
import { hasStash } from '../../chat/runtime/draft-stash';
import { useDirectory } from '../../projects/bot-listings';
import { useExchangeAnchors } from '../../projects/consults/exchange-anchors';
import { chatControllerRegistry } from '../../sessions/runtime/chat-controller-registry';
import { useOffloadRelease } from '../../sessions/runtime/use-offload-release';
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

function Column() {
  useOffloadRelease();
  const id = useAuiState((s) => s.threadListItem?.remoteId ?? s.threads.mainThreadId);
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
  useDirectory.setState({ entries: new Map([['n', { loading: false, data: directory as never }]]) });
});

const press = () => fireEvent.click(screen.getByTestId('chat-composer-send'));
const linesInHome = () => Object.values(useExchangeAnchors.getState().bySession).flatMap(Object.keys);

const unloadHome = () => {
  for (const [listener] of vi.mocked(daemonWs.onEvent).mock.calls) listener({ type: 'chat.offloaded', chatId: 'home' });
};

/** Writes to the coordinator in Home, sends it and goes to another chat. Answers with how the worker replies. */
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
  mount(<Column />);
  await flush();
  await switchTo('home');
  const field = await findField();
  act(() => field.focus());
  typeInto(field, '@north');
  fireEvent.click(await screen.findByTestId('composer-bot-item-n'));
  typeInto(field, question);
  press();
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
