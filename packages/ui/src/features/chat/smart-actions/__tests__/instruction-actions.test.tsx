/**
 * What the chip's two buttons do, and that neither sends. Real assistant-ui
 * composers: the conversation's, and a workspace tab's own `ExternalThread`,
 * built the way `use-conversation-thread` builds it.
 */
import { useMemo, type ReactNode } from 'react';
import {
  AssistantRuntimeProvider,
  AuiConfig,
  AuiProvider,
  ComposerPrimitive,
  ExternalThread,
  ReadonlyThreadProvider,
  ThreadPrimitive,
  useAui,
  useExternalStoreRuntime,
  type ThreadMessage,
} from '@assistant-ui/react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ThreadComposerProvider } from '../../composer/thread-composer';
import { user } from '../../messages/turn/__tests__/fixtures';

const f = vi.hoisted(() => ({ openDraft: vi.fn(), send: vi.fn(), chatConfig: null as object | null }));
vi.mock('../../runtime/chat-extras', () => ({ useChatExtras: () => ({ state: { chatConfig: f.chatConfig } }) }));
vi.mock('@/features/sessions/new-thread/use-open-new-thread-draft', () => ({
  useOpenNewThreadDraft: () => f.openDraft,
}));

import { InstructionChip } from '../InstructionChip';

const MESSAGES: ThreadMessage[] = [user('Hi')];
const NO_MESSAGES: ThreadMessage[] = [];
const chip = (name: string) => <InstructionChip target={{ token: '/review', insertText: `/review ${name}` }} />;

/** Where in the chat its chip is: the thread and the composer around it differ. */
const PLACES: Record<string, (name: string) => ReactNode> = {
  'beside its messages': chip,
  // The nearest composer is the message's own, for editing it.
  'in a message': (name) => <ThreadPrimitive.Messages components={{ Message: () => chip(name) }} />,
  // It has a thread, and no composer.
  'in a sub-agent’s transcript': (name) => (
    <ReadonlyThreadProvider messages={NO_MESSAGES}>{chip(name)}</ReadonlyThreadProvider>
  ),
};
function Chat({ name, place }: { name: string; place: string }) {
  return (
    <ThreadComposerProvider>
      <section aria-label={name}>
        {PLACES[place]!(name)}
        <ComposerPrimitive.Root>
          <ComposerPrimitive.Input data-mf-composer-input="" aria-label={`Message ${name}`} />
        </ComposerPrimitive.Root>
      </section>
    </ThreadComposerProvider>
  );
}
function Tab(props: { name: string; place: string }) {
  const aui = useAui();
  const config = useMemo(
    () => AuiConfig({ thread: ExternalThread({ messages: MESSAGES, isRunning: false, onNew: f.send }) }),
    [],
  );
  return (
    <div data-conversation-tab="active">
      <AuiProvider extends={aui} config={config}>
        <Chat {...props} />
      </AuiProvider>
    </div>
  );
}
function App({ place = 'beside its messages' }: { place?: string }) {
  const runtime = useExternalStoreRuntime<ThreadMessage>({ messages: MESSAGES, onNew: f.send });
  return (
    <TooltipProvider>
      <AssistantRuntimeProvider runtime={runtime}>
        <Chat name="column" place={place} />
        <Tab name="fork" place={place} />
        <Tab name="task" place={place} />
        <section aria-label="no chat">{chip('loose')}</section>
      </AssistantRuntimeProvider>
    </TooltipProvider>
  );
}
const field = (name: string) => screen.getByLabelText<HTMLTextAreaElement>(`Message ${name}`);
const press = (name: string, button: string) =>
  fireEvent.click(within(screen.getByRole('region', { name })).getByRole('button', { name: button }));

beforeEach(() => {
  vi.clearAllMocks();
  f.chatConfig = { projectId: 'proj-7', adapterId: 'codex' };
});

it.each(Object.keys(PLACES))('adds to its own chat’s draft, on a line of its own, from a chip %s', async (place) => {
  render(<App place={place} />);
  fireEvent.change(field('fork'), { target: { value: 'draft   \n\n' } });
  await waitFor(() => expect(field('fork').value).toBe('draft   \n\n'));
  for (const name of ['fork', 'column', 'task']) {
    press(name, 'Add to composer');
    expect(document.activeElement).toBe(field(name));
  }
  await waitFor(() =>
    expect(['fork', 'column', 'task'].map((name) => field(name).value)).toEqual([
      'draft\n/review fork',
      '/review column',
      '/review task',
    ]),
  );
  press('no chat', 'Add to composer');
  await waitFor(() => expect(field('column').value).toBe('/review column\n/review loose'));
  expect(f.send).not.toHaveBeenCalled();
  expect(f.openDraft).not.toHaveBeenCalled();
});

it('opens a draft in the source chat’s project and adapter, and none without a project', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { unmount } = render(<App />);
  press('column', 'Run in a new session');
  const draft = { projectId: 'proj-7', adapterId: 'codex', prefill: '/review column' };
  expect(f.openDraft.mock.calls).toEqual([[draft]]);
  unmount();
  f.chatConfig = null;
  render(<App />);
  press('column', 'Run in a new session');
  expect(f.openDraft).toHaveBeenCalledTimes(1);
  expect(warn).toHaveBeenCalledWith('[smart-actions] source chat has no project; cannot start a session');
  expect(f.send).not.toHaveBeenCalled();
  warn.mockRestore();
});
