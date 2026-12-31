/**
 * What a chat tab's pill says about its chat: the title as the session list has
 * it now, and whether it works or needs you. A side chat is in no list, so it
 * has a fixed title and its state comes from its own controller.
 */
import { useAuiState, type AssistantState } from '@assistant-ui/react';
import { findByChatId, useChatTitle } from '@/features/chat/orchestration/use-session-items';
import { useSessionName } from '@/features/projects/placed-name';
import {
  hasPendingGate,
  isRunningFromState,
  useOptionalControllerState,
  useSideChatController,
} from '@/features/side-chat/use-side-chat-controller';
import { StateWord, type WorkState } from '@/features/shared/StateWord';
import type { SessionCustom } from '@/features/sessions/view-model/chat-to-thread-custom';
import { sessionStatus } from '@/features/sessions/view-model/session-status';
import { cn } from '@/lib/utils';
import type { RunTab } from '@/store/run-pane';

export type ConversationState = Exclude<WorkState, 'failed'> | 'needs-you' | null;

export function useConversationTitle(tab: RunTab): string {
  const listed = tab.kind === 'chat' && tab.role !== 'side' ? (tab.chatId ?? '') : '';
  return useChatTitle(listed) ?? tab.title;
}

/** The titles the pills of these tabs show: a chat's from the session list, another tab's as given. */
export function useConversationTitles(tabs: RunTab[], given: string[]): string[] {
  const nameOf = useSessionName();
  const titles = useAuiState((s) =>
    JSON.stringify(
      tabs.map((tab, index) => {
        const listed = tab.kind === 'chat' && tab.role !== 'side';
        const item = listed ? findByChatId(s.threads.threadItems, tab.chatId ?? '') : undefined;
        return (item && nameOf({ ...item, custom: item.custom as unknown as SessionCustom })?.trim()) || given[index];
      }),
    ),
  );
  return JSON.parse(titles) as string[];
}

function listedState(items: AssistantState['threads']['threadItems'], tab: RunTab): ConversationState {
  const custom = findByChatId(items, tab.chatId ?? '')?.custom as SessionCustom | undefined;
  if (!custom) return null;
  const status = sessionStatus(custom);
  if (status === 'needs-you') return custom.waitingReason ?? 'needs-you';
  return status === 'running' ? 'working' : null;
}

function useListedState(tab: RunTab) {
  return useAuiState((s) => listedState(s.threads.threadItems, tab));
}

function useSideState(tab: RunTab): ConversationState {
  const state = useOptionalControllerState(useSideChatController(tab.chatId));
  if (state == null) return null;
  return hasPendingGate(state) ? 'needs-you' : isRunningFromState(state) ? 'working' : null;
}

function Dot({ tabId, state }: { tabId: string; state: ConversationState }) {
  if (state == null) return null;
  const waiting = state !== 'working';
  return (
    <span
      data-testid={`workspace-tab-state-${tabId}`}
      data-state={waiting ? 'waiting' : 'working'}
      role="img"
      aria-label={waiting ? 'Needs you' : 'Running'}
      className={cn('absolute -top-0.5 -right-0.5 size-1.5 rounded-full', waiting ? 'bg-warning' : 'bg-primary')}
    />
  );
}

const ListedDot = ({ tab }: { tab: RunTab }) => <Dot tabId={tab.id} state={useListedState(tab)} />;
const SideDot = ({ tab }: { tab: RunTab }) => <Dot tabId={tab.id} state={useSideState(tab)} />;

export function ConversationTabDot({ tab }: { tab: RunTab }) {
  return tab.role === 'side' ? <SideDot tab={tab} /> : <ListedDot tab={tab} />;
}

const ListedWord = ({ tab }: { tab: RunTab }) => <Word state={useListedState(tab)} />;
const SideWord = ({ tab }: { tab: RunTab }) => <Word state={useSideState(tab)} />;
const Word = ({ state }: { state: ConversationState }) => state && <StateWord state={state} />;

/** The state in a list of tabs, where there is room for the word. */
export function ConversationTabWord({ tab }: { tab: RunTab }) {
  if (tab.kind !== 'chat') return null;
  return tab.role === 'side' ? <SideWord tab={tab} /> : <ListedWord tab={tab} />;
}

/** How many of these chats wait for the person. */
export function useWaitingConversations(tabs: RunTab[]): number {
  const chats = tabs.filter((tab) => tab.kind === 'chat');
  const waits = (state: ConversationState) => state !== null && state !== 'working';
  const listed = useAuiState(
    (s) => chats.filter((tab) => tab.role !== 'side' && waits(listedState(s.threads.threadItems, tab))).length,
  );
  // A session has one side chat, so one row of tabs has at most one.
  const side = chats.find((tab) => tab.role === 'side');
  const sideState = useOptionalControllerState(useSideChatController(side?.chatId));
  return listed + Number(sideState !== null && hasPendingGate(sideState));
}
