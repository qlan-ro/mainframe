/**
 * Home's message box with two projects' coordinators, and the real controller of one of them over a fake worker.
 * Import it before any module it replaces.
 */
import { Harness } from '../../chat/composer/__tests__/composer-field-harness';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, expect, vi } from 'vitest';
import type { AssistantRuntime } from '@assistant-ui/react';
import type { BotDirectory, BotFace } from '@qlan-ro/mainframe-types';
import { findField, pressKey, setFieldMode, typeInto } from '../../chat/composer/__tests__/composer-field-driver';
import { useDraftContent } from '../../chat/composer/draft-content/draft-content-store';
import { makeController, makeChat, type ControllerRig } from '../../chat/controller/__tests__/acp-test-kit';
import { BotExchangeSlots } from '../../chat/messages/BotExchanges';
import { resetOutbox } from '../../chat/outbox/__tests__/outbox-kit';
import { useExchangeAnchors } from '../../projects/consults/exchange-anchors';
import { useDirectory } from '../../projects/bot-listings';
import { usePlacement } from '../../projects/placement/placement-store';
import { chatControllerRegistry } from '../../sessions/runtime/chat-controller-registry';
import { DaemonPortProvider } from '../../sessions/runtime/daemon-port-context';
import { getChat } from '@/lib/api/chats';
import { useUnreadStore } from '@/store/unread-store';
import { CoordinatorMentions } from '../coordinators/CoordinatorMentions';

/** The coordinator's conversation. The composer harness also offers it as a session. */
export const CHAT = 'chat-9';
const fake = vi.hoisted(() => ({
  list: vi.fn(),
  open: vi.fn(),
  opened: vi.fn(),
  upload: vi.fn(),
  bound: vi.fn(),
  access: vi.fn(),
  threads: [] as { remoteId: string; custom: { unreadAt?: string } }[],
}));
vi.mock('@/lib/api/project-bots', () => ({ projectBots: { list: fake.list, open: fake.open } }));
vi.mock('@/lib/api/attachments', () => ({ uploadAttachments: fake.upload }));
vi.mock('@/lib/api/chats', () => ({
  getChat: vi.fn(),
  getChatWorkflowRuns: vi.fn().mockResolvedValue([]),
  resumeChat: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/session-nav', () => ({ openSessionById: fake.opened, openSessionOn: vi.fn() }));
vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn(), info: vi.fn() } }));
vi.mock('../../cloud/workspace', async (original) => ({
  ...(await original<typeof import('../../cloud/workspace')>()),
  hasLocalBinding: fake.bound,
  projectAccess: fake.access,
}));
vi.mock('../../chat/view-model/message-data', async (original) => ({
  ...(await original<typeof import('../../chat/view-model/message-data')>()),
  useThreadMessages: () => [],
}));
vi.mock('../../sessions/runtime/use-thread-items', () => ({ useThreadItems: () => fake.threads }));
const projects = [
  { id: 'n', name: 'northwind' },
  { id: 'l', name: 'larder-web' },
];
vi.mock('../../sessions/use-projects', () => ({ useProjects: () => ({ projects }) }));

export const coordinator = (id: string, chatId: string | null, face: BotFace = 'pip') => ({
  id,
  name: 'Coordinator',
  coordinator: true,
  face,
  chatId,
});
const bots = { n: coordinator('n-lead', CHAT), l: coordinator('l-lead', null, 'nova') };
const listing = (bot: object) => ({ loading: false, data: { bots: [bot] } as unknown as BotDirectory });

export let rig: ControllerRig;
export let runtime: AssistantRuntime;

export function start(options?: Parameters<typeof makeController>[1]) {
  rig = makeController(CHAT, options);
  vi.spyOn(chatControllerRegistry, 'getOrCreate').mockReturnValue(rig.ctrl);
}

beforeEach(() => {
  vi.clearAllMocks();
  // jsdom has no picture previews.
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:logo');
  setFieldMode('textarea');
  localStorage.clear();
  resetOutbox();
  fake.threads = [];
  fake.bound.mockReturnValue(false);
  fake.access.mockReturnValue(null);
  fake.list.mockImplementation(async (_port, id: string) => ({ bots: [bots[id as keyof typeof bots]] }));
  fake.open.mockResolvedValue({ id: CHAT });
  fake.upload.mockResolvedValue(['att-1']);
  vi.mocked(getChat).mockResolvedValue(makeChat({ id: CHAT }));
  useDraftContent.setState({ byThread: {} });
  useExchangeAnchors.setState({ bySession: {} });
  useUnreadStore.setState({ unread: new Set() });
  usePlacement.setState({ pins: {}, opened: {} });
  useDirectory.setState({
    entries: new Map([
      ['n', listing(bots.n)],
      ['l', listing(bots.l)],
    ]),
  });
  start();
});

export async function openHome(around: (home: ReactNode) => ReactNode = (home) => home) {
  render(
    <DaemonPortProvider port={31415}>
      {around(
        <CoordinatorMentions conversation="home">
          <BotExchangeSlots>{null}</BotExchangeSlots>
          <Harness onRuntime={(value) => (runtime = value)} />
        </CoordinatorMentions>,
      )}
    </DaemonPortProvider>,
  );
  const field = await findField();
  act(() => field.focus());
  return field;
}

export async function mention(field: HTMLElement, query = '@north') {
  typeInto(field, query);
  await screen.findByTestId('composer-bot-item-n');
  pressKey(field, 'Enter');
  await waitFor(() => expect(screen.queryByTestId('composer-bot-item-n')).toBeNull());
}

export async function write(text = 'Is this the right logo?') {
  const field = await openHome();
  act(() => useDraftContent.getState().add('thread-1', [{ kind: 'quote', quote: 'Use the new logo', note: '' }]));
  const picture = new File(['pixels'], 'logo.png', { type: 'image/png' });
  await act(async () => runtime.thread.composer.addAttachment(picture));
  await mention(field);
  typeInto(field, text);
  return field;
}
export const send = () => fireEvent.click(screen.getByRole('button', { name: 'Send' }));
export const sent = async (times = 1) => {
  await waitFor(() => expect(rig.acpClient.promptCalls).toHaveLength(times));
  return rig.acpClient.promptCalls[times - 1]!;
};
export const line = () => screen.findByTestId(`home-sent-${CHAT}`);

export { fake };
