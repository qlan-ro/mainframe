/** An automation an assistant proposes: confirmed on its card, then followed as it is now. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { AutomationCreateInput, AutomationProposal, AutomationSummary } from '@qlan-ro/mainframe-types';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { TooltipProvider } from '@/components/ui/tooltip';
import { resetAutomationsNav, useAutomationsNav } from '@/features/automations/data/use-automations-nav';
import { resetAutomationsStore, useAutomationsStore } from '@/features/automations/data/use-automations-store';
import type { AutomationsGateway } from '@/features/automations/data/gateway';
import { BotLookProvider } from '@/features/chat/messages/bot/bot-look';
import { NativeMessageActions } from '@/features/chat/messages/native-message-actions';
import type { AcpChatController } from '@/features/chat/controller/acp-chat-controller';
import { buildChatExtras } from '@/features/chat/runtime/chat-extras';
import {
  assistant,
  bash,
  plainList,
  prompt,
  stamps,
  text,
  TurnFixture,
} from '@/features/chat/messages/turn/__tests__/fixtures';
import { useUiPrefs } from '@/store/ui-prefs';

const http = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@/lib/api/http', async (original) => ({
  ...(await original<object>()),
  request: (...args: unknown[]) => http.request(...args) as unknown,
}));

const input = (over: { prompt?: string; schedule?: object } = {}): AutomationCreateInput => ({
  name: 'Check the open PRs',
  scope: 'project',
  projectId: 'p1',
  definition: {
    triggers: [
      {
        id: 't',
        kind: 'schedule',
        schedule: (over.schedule ?? { type: 'weekly', days: [1], at: '09:00' }) as never,
        onMissed: 'run_once',
      },
    ],
    steps: [{ id: 's', kind: 'ask_agent', prompt: [over.prompt ?? 'List the open PRs, oldest first.'] }],
  },
});
const automation = (over: Partial<AutomationSummary> = {}): AutomationSummary => ({
  ...input(),
  projectId: 'p1',
  id: 'auto',
  enabled: true,
  createdAt: 1,
  updatedAt: 1,
  ...over,
});
const waiting: AutomationProposal = {
  id: 'p',
  action: 'create',
  automationId: 'auto',
  name: 'Check the open PRs',
  input: input(),
  status: 'pending',
  createdAt: '2027-01-04T10:12:00Z',
  changed: false,
  project: 'larder-web',
};

let stored: AutomationProposal;
let chats = 0;
const gateway = { setEnabled: vi.fn() };

beforeEach(() => {
  vi.clearAllMocks();
  chats++;
  resetAutomationsStore();
  resetAutomationsNav();
  useAutomationsStore.setState({ gateway: gateway as unknown as AutomationsGateway });
  useUiPrefs.setState({ sidebarView: 'sessions' } as never);
  http.request.mockImplementation(async (method: string) => {
    if (method === 'POST') throw new Error('Not expected');
    return [stored];
  });
});

const decides = (decided: Partial<AutomationProposal>) =>
  http.request.mockImplementation(async (method: string) => {
    if (method === 'GET') return [stored];
    stored = { ...stored, ...decided };
    return stored;
  });
const sent = () => http.request.mock.calls.filter(([method]) => method === 'POST').map(([, url]) => String(url));

function show(proposal: AutomationProposal, { call = {}, phone = false } = {}) {
  stored = proposal;
  const chatId = `chat-${chats}`;
  const state = { ...createChatThreadState(chatId), chatConfig: { id: chatId, projectId: 'p1' } as never };
  const part = {
    ...bash('call', ''),
    toolName: 'mcp__mainframe__automation_propose',
    args: { action: proposal.action, name: proposal.name },
    result: JSON.stringify({ proposalId: proposal.id, status: 'pending' }),
    ...call,
  } as never;
  const messages = [
    prompt('Every Monday morning, check the open PRs.', 'q'),
    assistant([part, text('This is what I’ll set up.')], 'a', {
      stamps: stamps('q', ['work', 'answer'], { facts: { end: 'finished' } }),
    }),
  ];
  render(
    <NativeMessageActions.Provider value={phone ? () => undefined : null}>
      <TooltipProvider>
        <BotLookProvider chatId={chatId} name="Juno">
          <TurnFixture
            rootId={chatId}
            messages={messages}
            scroll={plainList()}
            extras={buildChatExtras({} as AcpChatController, 1, state)}
          />
        </BotLookProvider>
      </TooltipProvider>
    </NativeMessageActions.Provider>,
  );
  return chatId;
}

it('says what runs, when and where, and becomes the automation once it is created', async () => {
  decides({ status: 'accepted', automation: automation() });
  const chatId = show(waiting);
  const card = await screen.findByTestId('automation-proposal-p');
  for (const words of ['List the open PRs, oldest first.', /^Every Mon at 9:00/, 'larder-web'])
    expect(card).toHaveTextContent(words instanceof RegExp ? /Every Mon at 9:00/ : words);
  expect(sent()).toEqual([]);

  fireEvent.click(screen.getByRole('button', { name: 'Create' }));
  const made = await screen.findByRole('button', {
    name: /Check the open PRs\s*Every Mon at 9:00( AM)? in larder-web/,
  });
  expect(sent()).toEqual([expect.stringMatching(new RegExp(`/api/chats/${chatId}/automation-proposals/p/accept$`))]);
  expect(screen.queryByRole('button', { name: 'Not now' })).toBeNull();

  fireEvent.click(made);
  expect(useAutomationsNav.getState().detailsAutomationId).toBe('auto');
  expect(useUiPrefs.getState().sidebarView).toBe('automations');
});

it('leaves one line after Not now', async () => {
  decides({ status: 'declined' });
  show(waiting);
  fireEvent.click(await screen.findByRole('button', { name: 'Not now' }));
  expect(await screen.findByText('Check the open PRs: not created')).toBeVisible();
  expect(sent()).toEqual([expect.stringMatching(/\/p\/decline$/)]);
});

it('marks what a change takes out and puts in', async () => {
  const after = input({
    prompt: 'List the open PRs, oldest first. Skip drafts.',
    schedule: { type: 'weekdays', at: '09:00' },
  });
  // The library may have read the saved change already.
  const saved = automation({ ...after, updatedAt: 2 });
  useAutomationsStore.setState({ libraries: { all: { definitions: [saved], runs: [] } } } as never);
  show({ ...waiting, action: 'change', automation: automation(), input: after });
  const card = await screen.findByTestId('automation-proposal-p');
  const marked = (tag: string) => [...card.querySelectorAll(tag)].map((node) => node.textContent);
  expect(marked('del')).toEqual(['Every Mon']);
  expect(marked('ins').map((words) => words?.trim())).toEqual(['Weekdays', 'Skip drafts.']);
  expect(card).toHaveTextContent(/Every Mon Weekdays at 9:00( AM)? in larder-web/);
  expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
});

it.each([
  ['turn_off', 'Turn off'],
  ['turn_on', 'Turn on'],
  ['delete', 'Delete'],
] as const)('asks before it does %s', async (action, words) => {
  show({ ...waiting, action, input: undefined, automation: automation() });
  expect(await screen.findByRole('button', { name: words })).toBeEnabled();
  const card = screen.getByTestId('automation-proposal-p');
  expect(card).toHaveTextContent('List the open PRs, oldest first.');
  expect(card).toHaveTextContent(/Every Mon at 9:00( AM)? in larder-web/);
  expect(card.querySelector('del, ins')).toBeNull();
  expect(screen.queryAllByText(/deletes the automation, its history/)).toHaveLength(action === 'delete' ? 1 : 0);
});

it('can’t be confirmed once the automation has changed', async () => {
  show({ ...waiting, action: 'delete', input: undefined, changed: true, automation: automation() });
  expect(await screen.findByText('This automation has changed since. Ask for it again.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Not now' })).toBeEnabled();
});

it('stays with its buttons when the worker refuses', async () => {
  show(waiting);
  fireEvent.click(await screen.findByRole('button', { name: 'Create' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Create' })).toBeEnabled());
  expect(sent()).toHaveLength(1);
});

it('shows an automation that is off, or gone, as that', async () => {
  show({ ...waiting, status: 'accepted', automation: automation({ enabled: false }) });
  expect(await screen.findByRole('button', { name: /Check the open PRs\s*Off in larder-web/ })).toBeVisible();
});

it('says that a deleted automation is gone', async () => {
  show({ ...waiting, status: 'accepted' });
  expect(await screen.findByText('Check the open PRs: deleted')).toBeVisible();
});

it('turns the automation off from its menu', async () => {
  gateway.setEnabled.mockImplementation(async () => {
    stored = { ...stored, automation: automation({ enabled: false, updatedAt: 2 }) };
    return stored.automation;
  });
  show({ ...waiting, status: 'accepted', automation: automation() });
  fireEvent.contextMenu(await screen.findByTestId('automation-card-auto'));
  expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
    'Run now',
    'Edit',
    'Turn off',
    'Delete',
  ]);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Turn off' }));
  expect(await screen.findByText('Off in larder-web')).toBeVisible();
  expect(gateway.setEnabled).toHaveBeenCalledWith('auto', false);
});

it('shows no card for a refused proposal', async () => {
  show(waiting, { call: { result: 'invalid_request: Say when it runs.', isError: true } });
  expect(await screen.findByText('This is what I’ll set up.')).toBeVisible();
  expect(screen.queryByTestId('automation-proposal-p')).toBeNull();
  expect(http.request).not.toHaveBeenCalled();
});

it('is confirmed on the phone, which has no screen to open the automation on', async () => {
  decides({ status: 'accepted', automation: automation() });
  show(waiting, { phone: true });
  fireEvent.click(await screen.findByRole('button', { name: 'Create' }));
  expect(await screen.findByTestId('automation-card-auto')).toHaveTextContent('in larder-web');
  expect(screen.queryByRole('button', { name: /Check the open PRs/ })).toBeNull();
});
