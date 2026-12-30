/**
 * The real gate mount with a chosen request at the front of its queue, under
 * fake time. jsdom lays nothing out, so `gate-layout` gives it a 300 px slot.
 */
import { afterEach, beforeEach, vi } from 'vitest';
import type { ReactNode } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { ControlUpdate, PermissionOption } from '@qlan-ro/mainframe-types';

vi.mock('../use-gate-queue', () => ({ useGateQueue: vi.fn() }));
/** Whether the message box holds anything. */
const composerDraft = vi.hoisted(() => ({ written: false }));
vi.mock('../../composer/send/use-submit-composition', () => ({ useHasDraft: () => composerDraft.written }));
vi.mock('../DelegatedGateProbes', () => ({ DelegatedGateProbes: () => null }));
import { useGateQueue, type GateSource, type PendingGate } from '../use-gate-queue';
import { ChatGateMount } from '../ChatGateMount';
import { GATE_ARM_MS } from '../GateGuard';
import { planDrafts, questionDrafts } from '../gate-drafts';
import type { ReplyFn } from '../gate-types';
import { installGateLayout, type GateLayout } from './gate-layout';

export const reply = vi.fn<ReplyFn>();
export let layout: GateLayout;
let resized: Map<() => void, Set<Element>>;

export const OPTIONS: PermissionOption[] = [
  { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
  { optionId: 'allow-always', name: 'Always allow', kind: 'allow_always' },
  { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' },
];

export const rule = (ruleContent: string): ControlUpdate => ({
  type: 'addRules',
  rules: [{ toolName: 'Bash', ruleContent }],
  behavior: 'allow',
  destination: 'localSettings',
});

export const asker = (name: string, title: string): GateSource => ({ name, title, matches: () => false });

interface GateSetup extends Partial<Omit<PendingGate, 'key' | 'entry'>> {
  id?: string;
  toolName?: string;
  /** Unchecked on arrival, so a test may suggest anything. */
  suggestions?: unknown;
  options?: PermissionOption[];
  synthesizedRequest?: boolean;
}

export function gate(
  input: Record<string, unknown>,
  {
    id = 'r1',
    chatId = 'chat-1',
    toolName = 'Bash',
    suggestions = [],
    options = OPTIONS,
    synthesizedRequest,
    ...pending
  }: GateSetup = {},
): PendingGate {
  return {
    key: `${chatId}:${id}`,
    chatId,
    reply,
    adapterId: 'claude',
    mode: undefined,
    from: null,
    ...pending,
    entry: {
      requestId: id,
      askedAt: 1,
      options,
      synthesizedRequest,
      request: {
        requestId: id,
        toolName,
        toolUseId: `tu-${id}`,
        input,
        suggestions: suggestions as ControlUpdate[],
      },
    },
  };
}

export const arm = () => act(() => vi.advanceTimersByTime(GATE_ARM_MS));

/** Shows a gate, armed. `next` puts another in its place, not armed yet. */
export function show(front: PendingGate | undefined, more = 0, around = (chat: ReactNode) => chat, inChat = false) {
  const ui = (gate: PendingGate | undefined) => {
    vi.mocked(useGateQueue).mockReturnValue({ chatId: 'chat-1', front: gate, more, waitingCalls: new Set() });
    return (
      <TooltipProvider>
        {around(
          <div data-testid="chat-thread">
            {inChat ? (
              <div data-mf-chat-thread>
                <ChatGateMount onAnswered={() => {}} />
              </div>
            ) : (
              <ChatGateMount />
            )}
          </div>,
        )}
      </TooltipProvider>
    );
  };
  const { rerender } = render(ui(front));
  arm();
  return { next: (gate: PendingGate | undefined) => rerender(ui(gate)) };
}

export const slot = () => screen.getByTestId('chat-thread-gate-slot');
export const option = (id: string) => screen.getByTestId(`chat-permission-option-${id}`);
/** The answers on offer, as their buttons read. */
export const offered = () => screen.queryAllByTestId(/^chat-permission-option-/).map((button) => button.textContent);
export const showRest = () => screen.queryByTestId('chat-permission-show-rest');
export const locked = () =>
  ['allow-once', 'allow-always'].map((id) => option(id).getAttribute('aria-disabled') === 'true');
export const LOCKED = [true, true];
export const FREE = [false, false];

/** A pointer click; `detail` counts the clicks in a row. */
export function press(element: HTMLElement, detail = 1) {
  fireEvent.pointerDown(element);
  fireEvent.pointerUp(element);
  fireEvent.click(element, { detail });
}
export const click = (testId: string) => press(screen.getByTestId(testId));
/** Enter on a button: it clicks on keydown, with no pointer. */
export function enter(element: HTMLElement) {
  element.focus();
  if (fireEvent.keyDown(element, { key: 'Enter' })) fireEvent.click(element, { detail: 0 });
}
export function scrollTo(top: number) {
  slot().scrollTop = top;
  fireEvent.scroll(slot());
}
export const resize = (target?: Element) =>
  act(() => {
    for (const [callback, targets] of resized) {
      if (!target || targets.has(target)) callback();
    }
  });

beforeEach(() => {
  vi.useFakeTimers();
  planDrafts.clear();
  questionDrafts.clear();
  reply.mockReset().mockResolvedValue(undefined);
  layout = installGateLayout({ cap: 300 });
  const callbacks = new Map<() => void, Set<Element>>();
  resized = callbacks;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly callback: () => void) {}
      observe = (target: Element) => {
        callbacks.set(this.callback, (callbacks.get(this.callback) ?? new Set()).add(target));
      };
      unobserve = () => {};
      disconnect = () => callbacks.delete(this.callback);
    },
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

export { composerDraft };
