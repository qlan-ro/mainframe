/**
 * The composer's right end (C8, C9): one button. Stop, naming and ending all that runs, while the draft is empty;
 * otherwise the send action, one arrow into a running turn. ⌘. stops either way.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useUiPrefs, type EnterWhileRunning } from '@/store/ui-prefs';
import { resetAdapters, seedAdapters } from '@/store/adapters';

interface World {
  running?: boolean;
  /** The turn waits on an open request: assistant-ui's thread reads as not running. */
  waiting?: boolean;
  /** The draft holds anything at all. */
  draft?: boolean;
  /** What it holds can be sent; follows `draft` unless set. */
  ready?: boolean;
  cancelling?: boolean;
  adapterId?: string;
  /** Background tasks, by kind. */
  tasks?: string[];
  delegated?: { taskId: string; status: string; resumedState?: string }[];
}

const { useWorld, cancel, withholdSends, tasks, toast, focusComposerOf, shortcut } = await vi.hoisted(async () => {
  const { create } = await import('zustand');
  return {
    useWorld: create<World>(() => ({})),
    cancel: vi.fn(),
    withholdSends: vi.fn(),
    tasks: { stopBackgroundTask: vi.fn(), cancelDelegatedTask: vi.fn(), listBackgroundTasks: vi.fn() },
    toast: { success: vi.fn(), error: vi.fn() },
    focusComposerOf: vi.fn(),
    shortcut: vi.fn<(id: string, run: () => void) => void>(),
  };
});
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (select: (s: unknown) => unknown) => {
    const { running = false, waiting = false } = useWorld();
    return select({ thread: { isRunning: running && !waiting } });
  },
}));
vi.mock('../../send/use-submit-composition', () => ({
  useHasDraft: () => useWorld().draft ?? false,
  useSendBlock: () => {
    const { ready, draft } = useWorld();
    return (ready ?? draft) ? undefined : 'Not ready';
  },
}));
vi.mock('@/lib/api/background-tasks', () => tasks);
vi.mock('@/lib/toast', () => ({ mfToast: toast }));
vi.mock('@/lib/daemon/acp-clients', () => import('@/features/session-panel/__tests__/task-stop-kit'));
vi.mock('../../focus-composer', () => ({ focusComposerOf }));
vi.mock('../../../orchestration/use-session-items', () => ({ useSessionItems: () => useWorld().delegated ?? [] }));
vi.mock('@/features/sessions/view-model/agent-provenance', () => ({ delegatedTasksOf: (items: unknown) => items }));
vi.mock('@/features/shortcuts/action-store', () => ({ useShortcutAction: shortcut }));
vi.mock('../../../runtime/chat-extras', async (importOriginal) => {
  const useChatExtras = () => {
    const { adapterId = 'claude', tasks: kinds = [], running, waiting, cancelling } = useWorld();
    const backgroundTasks = Object.fromEntries(kinds.map((kind) => [kind, { id: kind, kind }]));
    const runState = cancelling ? { type: 'cancelling' } : running ? { type: 'running', waiting } : { type: 'idle' };
    return {
      cancel,
      holdParked: async () => {},
      withholdSends,
      state: { chatId: 'chat-1', chatConfig: { adapterId }, backgroundTasks, runState },
    };
  };
  const { isTurnOpen } = await importOriginal<typeof import('../../../runtime/chat-extras')>();
  return {
    isTurnOpen,
    useChatExtras,
    useChatExtrasSelector: (select: (extras: unknown) => unknown) => select(useChatExtras()),
  };
});

import { childOf, connectTaskStops } from '@/features/session-panel/__tests__/task-stop-kit';
import { SendControls } from '../SendControls';
import { useComposerStop } from '../use-stop';

const submit = vi.fn();
const TWO_AGENTS = [
  { taskId: 't1', status: 'running' },
  { taskId: 't2', status: 'waiting' },
];

function show(world: World) {
  useWorld.setState(world, true);
  return render(
    <TooltipProvider>
      <SendControls submit={submit} />
    </TooltipProvider>,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  for (const request of [cancel, tasks.stopBackgroundTask, tasks.cancelDelegatedTask])
    request.mockResolvedValue(undefined);
  // The daemon's list names the launch of each background task the chat's events count.
  tasks.listBackgroundTasks.mockImplementation(async () =>
    (useWorld.getState().tasks ?? []).map((kind) => ({ id: kind, kind, toolUseId: `call-${kind}`, status: 'running' })),
  );
  useUiPrefs.setState({ enterWhileRunning: 'queue' });
  resetAdapters();
  const adapter = { description: '', installed: true, models: [] };
  seedAdapters([
    { ...adapter, id: 'claude', name: 'Claude', capabilities: { planMode: false, steer: true } },
    { ...adapter, id: 'codex', name: 'Codex', capabilities: { planMode: false } },
  ]);
});

/** The buttons on show, as their names; a disabled one in brackets. */
const buttons = () =>
  screen.getAllByRole('button').map((button) => {
    const name = button.getAttribute('aria-label');
    return (button as HTMLButtonElement).disabled || button.ariaDisabled === 'true' ? `(${name})` : name;
  });

describe('what it shows', () => {
  it.each<[string, World, string[]]>([
    ['nothing to send', {}, ['(Send)']],
    ['a draft', { draft: true }, ['Send']],
    ['a running turn', { running: true }, ['Stop the turn']],
    ['a draft not ready to send', { draft: true, ready: false }, ['(Send)']],
    ['a running turn and a draft', { running: true, draft: true }, ['Send when the agent finishes']],
    [
      'a running turn and a draft not ready to send, such as an upload',
      { running: true, draft: true, ready: false },
      ['(Send when the agent finishes)'],
    ],
    ['a turn waiting on your answer', { running: true, waiting: true }, ['Stop the turn']],
    [
      'a turn waiting on your answer and a draft',
      { running: true, waiting: true, draft: true },
      ['Send when the agent finishes'],
    ],
    [
      'a turn waiting on your answer and sub-agents',
      { running: true, waiting: true, delegated: TWO_AGENTS },
      ['Stop the turn and 2 sub-agents'],
    ],
    ['a turn being stopped', { running: true, cancelling: true }, ['(Stopping)']],
    ['a turn being stopped and a draft', { running: true, draft: true, cancelling: true }, ['(Stopping)']],
    ['sub-agents alone', { delegated: TWO_AGENTS }, ['Stop 2 sub-agents']],
    ['delegated chats alone and a draft', { delegated: TWO_AGENTS, draft: true }, ['Send']],
    [
      'background agents alone and a draft',
      { tasks: ['agent'], draft: true },
      ['Send when the background agents finish'],
    ],
    ['background commands alone and a draft', { tasks: ['command'], draft: true }, ['Send']],
    [
      'every sub-agent, but no command or monitor',
      { running: true, tasks: ['agent', 'workflow', 'command', 'monitor'], delegated: TWO_AGENTS.slice(1) },
      ['Stop the turn and 3 sub-agents'],
    ],
    ['one sub-agent', { running: true, tasks: ['agent'] }, ['Stop the turn and 1 sub-agent']],
    [
      'delegated tasks that finished, or were resumed as chats',
      {
        running: true,
        delegated: [
          { taskId: 'done', status: 'completed' },
          { taskId: 'resumed', status: 'running', resumedState: 'running' },
        ],
      },
      ['Stop the turn'],
    ],
    [
      'agents of an adapter that cannot stop them one by one',
      { running: true, adapterId: 'codex', tasks: ['agent'] },
      ['Stop the turn'],
    ],
  ])('with %s', (_name, now, expected) => {
    show(now);
    expect(buttons()).toEqual(expected);
  });

  it('sends by submitting the form', () => {
    show({ draft: true });
    expect(screen.getByTestId('chat-composer-send')).toHaveAttribute('type', 'submit');
  });
});

describe('Stop', () => {
  const click = () => fireEvent.click(screen.getByTestId('chat-composer-cancel'));

  it('cancels the turn and every sub-agent, says so once they stopped, and leaves the keyboard in its composer', async () => {
    const facade = await connectTaskStops();
    facade.agent('chat-1', 'call-agent');
    show({ running: true, tasks: ['agent'], delegated: TWO_AGENTS.slice(0, 1) });
    click();

    expect(cancel).toHaveBeenCalledOnce();
    expect(tasks.cancelDelegatedTask).toHaveBeenCalledExactlyOnceWith('chat-1', 't1', { silent: true });
    expect(focusComposerOf).toHaveBeenCalledExactlyOnceWith(screen.getByTestId('chat-composer-cancel'));
    // The turn's cancel leaves a background agent running: it gets its own.
    const own = { method: 'session/cancel', params: { sessionId: childOf('chat-1', 'call-agent') } };
    await waitFor(() => expect(facade.cancels()).toEqual([own]));
    expect(toast.success).not.toHaveBeenCalled();
    facade.agentIdle('chat-1', 'call-agent');
    await waitFor(() => expect(toast.success).toHaveBeenCalledExactlyOnceWith('Stopped · 2 sub-agents stopped'));
    expect(tasks.stopBackgroundTask).not.toHaveBeenCalled();
  });

  it('with only sub-agents running, cancels no turn, and withholds what is not written yet', async () => {
    show({ delegated: TWO_AGENTS.slice(0, 1) });
    click();

    expect(cancel).not.toHaveBeenCalled();
    expect(tasks.cancelDelegatedTask).toHaveBeenCalledOnce();
    expect(withholdSends).toHaveBeenCalledOnce();
    await waitFor(() => expect(toast.success).toHaveBeenCalledExactlyOnceWith('Stopped 1 sub-agent'));
  });

  it('reports what it could not stop', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    cancel.mockRejectedValueOnce(new Error('daemon gone'));
    show({ running: true });
    click();
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledExactlyOnceWith('Couldn’t stop everything', { description: 'daemon gone' }),
    );
  });

  it('reports a sub-agent its chat’s connection does not offer to stop, and never kills it another way', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await connectTaskStops();
    show({ tasks: ['agent'] });
    click();
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledExactlyOnceWith('Couldn’t stop everything', {
        description: '“A sub-agent” can no longer be stopped here.',
      }),
    );
    expect(tasks.stopBackgroundTask).not.toHaveBeenCalled();
  });

  it.each<[string, World]>([
    ['nothing runs', {}],
    ['it is stopping already', { running: true, cancelling: true }],
  ])('does nothing when %s', (_name, now) => {
    useWorld.setState(now, true);
    renderHook(() => useComposerStop()).result.current.stop(null);
    expect(cancel).not.toHaveBeenCalled();
    expect(focusComposerOf).not.toHaveBeenCalled();
  });

  it('⌘. stops the turn that runs now, not sub-agents alone, and nothing once its composer is gone', () => {
    const press = () => shortcut.mock.lastCall![1]();
    const view = show({ delegated: TWO_AGENTS });
    press();
    expect(tasks.cancelDelegatedTask).not.toHaveBeenCalled();

    act(() => useWorld.setState({ running: true }, true));
    press();
    expect(shortcut).toHaveBeenLastCalledWith('chat.stop', expect.any(Function));
    expect(cancel).toHaveBeenCalledOnce();
    expect(view.container).toContainElement(focusComposerOf.mock.lastCall![0] as HTMLElement);

    view.unmount();
    press();
    expect(cancel).toHaveBeenCalledOnce();
  });

  it.each<[string, World]>([
    ['runs', { running: true }],
    ['waits on your answer', { running: true, waiting: true }],
  ])('⌘. stops a turn that %s while the draft hides the Stop button', (_name, turn) => {
    show({ ...turn, draft: true });
    expect(screen.queryByTestId('chat-composer-cancel')).not.toBeInTheDocument();
    shortcut.mock.lastCall![1]();
    expect(cancel).toHaveBeenCalledOnce();
  });
});

describe('the send arrow while a turn runs', () => {
  const arrow = () => screen.getByTestId('chat-composer-send-running');

  it.each<[EnterWhileRunning, string, string]>([
    ['queue', 'Send when the agent finishes', 'Alt+Enter sends now'],
    ['steer', 'Send now', 'Alt+Enter sends when the agent finishes'],
  ])('with %s preferred does that, looks the same, and tells screen readers both keys', (preferred, name, other) => {
    useUiPrefs.setState({ enterWhileRunning: preferred });
    show({ running: true, draft: true });

    expect(arrow()).toHaveAccessibleName(name);
    expect(arrow()).toHaveAccessibleDescription(other);
    expect(arrow()).toHaveAttribute('aria-keyshortcuts', 'Enter');
    expect(arrow()).toHaveTextContent('');
    fireEvent.click(arrow());
    expect(submit).toHaveBeenCalledExactlyOnceWith(preferred);
  });

  it('queues, with no other way to offer, for an agent that cannot take messages mid-turn', () => {
    useUiPrefs.setState({ enterWhileRunning: 'steer' });
    show({ running: true, draft: true, adapterId: 'codex' });

    expect(arrow()).toHaveAccessibleName('Send when the agent finishes');
    expect(arrow()).not.toHaveAccessibleDescription();
    fireEvent.click(arrow());
    expect(submit).toHaveBeenCalledExactlyOnceWith('queue');
  });
});
