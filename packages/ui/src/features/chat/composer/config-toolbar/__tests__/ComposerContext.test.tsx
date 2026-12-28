/** The context gauge (C2), its card, what fills the window, and Compact. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { Chat, ContextBreakdown } from '@qlan-ro/mainframe-types';
import {
  createChatThreadState,
  reduceChatThreadState,
} from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { SkillsProvider } from '@/features/skills/use-chat-skills';
import { getAcpFacadeClient, resetAcpFacadeClients } from '@/lib/daemon/acp-clients';
// What the daemon serves for a `get_context_usage` response recorded from
// Claude Code 2.1.318 after one turn (the adapter test pins the two together).
import recorded from '../__fixtures__/context-breakdown-claude.json';

interface Usage {
  percentage: number;
  totalTokens: number;
  maxTokens: number;
}
interface Scene {
  id: string;
  /** The daemon's chat; null while a local draft has none. */
  saved: Partial<Chat> | null;
  usage: Usage | null;
  empty: boolean;
}

const append = vi.fn();
let scene: Scene;
vi.mock('@assistant-ui/react', () => ({
  useAui: () => ({ thread: { append } }),
  useAuiState: () => scene.empty,
}));
function mockExtras() {
  const { id, saved, usage } = scene;
  let state = createChatThreadState(id);
  if (saved) state = reduceChatThreadState(state, { type: 'chat.config.updated', chat: { id, ...saved } as Chat });
  if (usage) state = reduceChatThreadState(state, { type: 'context.usage', ...usage });
  return { state };
}
vi.mock('../../../runtime/chat-extras', () => ({
  useChatExtras: () => mockExtras(),
  useChatExtrasSelector: (select: (extras: unknown) => unknown) => select(mockExtras()),
}));
const getContextBreakdown = vi.fn<(port: number, chatId: string) => Promise<ContextBreakdown | null>>();
vi.mock('@/lib/api/context', () => ({
  getContextBreakdown: (port: number, id: string) => getContextBreakdown(port, id),
}));

import { TooltipProvider } from '@/components/ui/tooltip';
import { ComposerContext } from '../ComposerContext';
import { resetContextBreakdownCache } from '../use-context-breakdown';

const ui = () => (
  <DaemonPortProvider port={31999}>
    <SkillsProvider>
      <TooltipProvider>
        <ComposerContext />
      </TooltipProvider>
    </SkillsProvider>
  </DaemonPortProvider>
);
function show(next: Partial<Scene>) {
  scene = { id: 'chat-1', saved: { adapterId: 'claude' }, usage: null, empty: true, ...next };
  return render(ui());
}
/** What the chat's session lists on this connection: Mainframe's own command, then the running agent's. */
const listCommands = (adapterId: string, names: string[]) =>
  getAcpFacadeClient(adapterId).commands.replace(
    'chat-1',
    ['launch-config', ...names].map((name, index) => ({
      type: 'command',
      name,
      description: '',
      _meta: { '_mainframe.dev': index === 0 ? { source: 'mainframe' } : { source: 'provider', adapterId } },
    })),
  );
const at = (percentage: number): Partial<Scene> => ({
  usage: { percentage, totalTokens: percentage * 2000, maxTokens: 200_000 },
});

const button = () => screen.getByTestId('composer-context-percent');
const card = () => screen.queryByRole('dialog', { name: 'Context usage' });
const used = () => screen.getByRole('progressbar', { name: 'Context used' }).getAttribute('aria-valuenow');
/** The card's header as a reader sees it: the overall percentage, then the token counts. */
const header = () => screen.getByTestId('composer-context-header');
const breakdownRows = () =>
  within(screen.queryByRole('list', { name: 'Context breakdown' }) ?? document.createElement('ul'))
    .queryAllByRole('listitem')
    .map((row) => row.textContent);

const open = () =>
  act(async () => {
    button().focus();
    fireEvent.click(button());
  });
/** Escape leaves focus on the button, so the card comes back by click. */
const reopen = () => act(async () => void fireEvent.click(button()));
const close = () => fireEvent.keyDown(button(), { key: 'Escape' });

beforeEach(() => {
  vi.clearAllMocks();
  resetContextBreakdownCache();
  getContextBreakdown.mockResolvedValue(null);
  resetAcpFacadeClients();
  listCommands('claude', ['compact', 'review']);
});

it.each<[string, Partial<Scene>, string | null]>([
  ['an empty local draft', { id: '__LOCALID_draft', saved: null }, 'Context 0% used'],
  ['a draft whose first send is creating the chat', { id: '__LOCALID_sending', saved: null, empty: false }, null],
  ['an empty draft the daemon already knows', { id: '__LOCALID_adopting' }, null],
  ['an empty chat without a report', { id: 'side-chat' }, null],
  ['saved tokens without a window', { saved: { lastContextTokensInput: 380_000 } }, null],
  [
    'a reopened chat with saved totals',
    { saved: { lastContextTokensInput: 380_000, lastContextTotalTokens: 380_000, lastContextMaxTokens: 400_000 } },
    'Context 95% used · 380K / 400K tokens',
  ],
])('reads the gauge for %s', async (_case, next, name) => {
  show(next);

  expect(screen.queryAllByRole('button').map((el) => [el.getAttribute('aria-label'), el.textContent])).toEqual(
    name ? [[name, name.includes('95%') ? '95%' : '']] : [],
  );
  expect(getContextBreakdown).not.toHaveBeenCalled();
});

it.each([
  [79, 'Context 79% used · 158K / 200K tokens', 'text-muted-foreground!', true],
  [80, 'Context 80% used · 160K / 200K tokens', 'text-warning!', true],
  [94, 'Context 94% used · 188K / 200K tokens', 'text-warning!', true],
  [94.6, 'Context 95% used · 189.2K / 200K tokens', 'text-warning!', true],
  [95, 'Context 95% used · 190K / 200K tokens', 'text-crit!', true],
])('at %s %% reads "%s" in %s, and offers Compact: %s', async (percent, name, ink, compact) => {
  show(at(percent));
  await open();

  expect(button()).toHaveAccessibleName(name);
  const inks = ['text-muted-foreground!', 'text-warning!', 'text-crit!'];
  expect(inks.filter((tone) => button().classList.contains(tone))).toEqual([ink]);
  expect(screen.queryAllByRole('button', { name: 'Compact conversation' })).toHaveLength(compact ? 1 : 0);
});

it('opens the labelled card on click and closes it on Escape', async () => {
  show(at(84));
  expect(button()).toHaveAccessibleName('Context 84% used · 168K / 200K tokens');

  act(() => button().focus());
  expect(card()).toBeNull();
  await open();
  expect(button()).toHaveFocus();
  expect(button()).toHaveAccessibleName('Context 84% used · 168K / 200K tokens');
  expect(header()).toBeVisible();
  expect(header()).toHaveTextContent(/^Context84%168K \/ 200K tokens$/);
  expect(used()).toBe('84');

  close();
  expect(card()).toBeNull();
});

it('⇥ from the gauge reaches Compact, which sends /compact and closes the card', async () => {
  show(at(95));
  await open();
  fireEvent.keyDown(button(), { key: 'Tab' });
  const compact = screen.getByTestId('composer-context-compact');
  expect(compact).toHaveFocus();

  fireEvent.click(compact);

  expect(append).toHaveBeenCalledExactlyOnceWith({ role: 'user', content: [{ type: 'text', text: '/compact' }] });
  expect(card()).toBeNull();
});

it.each<[string, string, string[], boolean]>([
  ['a session that lists it', 'claude', ['compact'], true],
  ['a Claude session whose process is not running', 'claude', [], true],
  ['a Claude session that lists others but not it', 'claude', ['review'], false],
  ['an agent with no compact command', 'codex', [], false],
])('offers Compact by what the agent has: %s', async (_case, adapterId, names, offered) => {
  listCommands(adapterId, names);
  show({ ...at(97), saved: { adapterId } });
  await open();

  expect(screen.queryAllByRole('button', { name: 'Compact conversation' })).toHaveLength(offered ? 1 : 0);
});

describe('what fills the window', () => {
  const breakdown = recorded as ContextBreakdown;
  const turn = { usage: { percentage: 4.4449, totalTokens: 44_449, maxTokens: 1_000_000 } };

  it('is fetched when the card opens, and drawn as a row and a slice each', async () => {
    getContextBreakdown.mockResolvedValue(breakdown);
    show(turn);
    expect(getContextBreakdown).not.toHaveBeenCalled();

    await open();

    expect(getContextBreakdown).toHaveBeenCalledExactlyOnceWith(31999, 'chat-1');
    expect(breakdownRows()).toHaveLength(4);
    expect(screen.getByText('Conversation')).toBeVisible();
    fireEvent.click(screen.getByTestId('composer-context-overhead'));
    expect(breakdownRows()).toContain('System prompt2.7K0.3%');
    expect(breakdownRows()).toContain('Skills10K1.0%');
    expect(breakdownRows()).toContain('Kept free for compacting33K3.3%');
    expect(breakdownRows()).toContain('Free922.6K92.3%');
    // The conversation, everything else as one, the free track, then the buffer at the right end.
    const slices = [...screen.getByTestId('composer-context-breakdown-bar').children] as HTMLElement[];
    expect(slices.map((slice) => slice.style.width)).toEqual(['1.3757%', '3.0692%', '', '3.3%']);
    expect(header()).toHaveTextContent(/^Context4%44.4K \/ 1M tokens$/);
    expect(used()).toBe('4');
  });

  it.each([
    ['names the threshold the agent reports', breakdown, 'Keeps a summary. Automatic at 97%.'],
    ['says nothing about one it does not', { ...breakdown, autoCompactTokens: undefined }, 'Keeps a summary.'],
  ])('beside Compact it %s', async (_case, answer, note) => {
    getContextBreakdown.mockResolvedValue(answer);
    show(turn);
    await open();

    expect(screen.getByRole('button', { name: 'Compact conversation' })).toHaveAccessibleDescription(note);
  });

  it.each([
    ['an agent that reports none', null],
    ['one measured at other totals than those on screen', { ...breakdown, totalTokens: 40_000 }],
  ])('stays a plain bar for %s', async (_case, answer) => {
    getContextBreakdown.mockResolvedValue(answer);
    show(turn);
    await open();

    expect(breakdownRows()).toEqual([]);
    expect(header()).toHaveTextContent(/^Context4%44.4K \/ 1M tokens$/);
    expect(used()).toBe('4');
  });

  it.each([
    ['a breakdown', breakdown, 4],
    ['none', null, 0],
  ])('is asked for once a turn, when the answer is %s', async (_answer, answer, rows) => {
    getContextBreakdown.mockResolvedValue(answer);
    const { rerender } = show(turn);
    await open();
    close();
    await reopen();
    expect(getContextBreakdown).toHaveBeenCalledTimes(1);
    expect(breakdownRows()).toHaveLength(rows);

    close();
    scene = { ...scene, usage: { percentage: 5, totalTokens: 50_000, maxTokens: 1_000_000 } };
    rerender(ui());
    await reopen();
    expect(getContextBreakdown).toHaveBeenCalledTimes(2);
  });

  it('shows no Compact action and requests no breakdown before the first message', async () => {
    show({ id: '__LOCALID_draft', saved: null });
    await open();

    expect(header()).toHaveTextContent(/^Context0%$/);
    expect(screen.queryByRole('button', { name: 'Compact conversation' })).toBeNull();
    expect(getContextBreakdown).not.toHaveBeenCalled();
  });
});
