'use client';

/**
 * SideChatToggle — the chat header's side-chat affordance (todo #344,
 * `side-chat-toggle-<parentChatId>`). With no side chat, it opens one. With one,
 * it shows its workspace tab, or takes the tab away while it is in front; the
 * side chat itself stays. Its status reads the side chat's running/waiting state
 * off the controller `useSideChatTab` keeps live, tab open or not (UI rule 8).
 * Renders nothing for a draft or a non-regular (archived) thread (AC 19) —
 * mirrors the session/tab context-menu guards.
 */
import { ChatsIcon } from '@/components/ui/glyphs';
import { useAuiState } from '@assistant-ui/react';
import { ContextMenuItem } from '@/components/ui/context-menu';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { activeSessionCustom } from '@/features/sessions/view-model/chat-to-thread-custom';
import { useChatComputer } from '@/features/computer-use/use-computer';
import { closeChatTab, useChatTabInFront } from '@/features/workspace-chat/conversation-tabs';
import { useOpenSideChat } from './use-open-side-chat';
import { openSideChatTab } from './use-side-chat-tab';
import {
  hasPendingGate,
  isRunningFromState,
  useOptionalControllerState,
  useSideChatController,
} from './use-side-chat-controller';

type Status = 'none' | 'idle' | 'running' | 'waiting';

const STATUS_TONE: Record<Status, string> = {
  none: 'text-muted-foreground group-hover/button:text-foreground',
  idle: 'text-accent-ink',
  running: 'animate-pulse text-accent-ink motion-reduce:animate-none',
  waiting: 'text-warning',
};

export function SideChatToggle({ menu = false, collapse = false }: { menu?: boolean; collapse?: boolean } = {}) {
  // A session started in this run keeps its local id as the item's id; the daemon knows it by `remoteId`.
  const parentChatId = useAuiState((s) => s.threadListItem?.remoteId ?? s.threadListItem?.id ?? null);
  const itemStatus = useAuiState((s) => s.threadListItem?.status);
  const sideChatId = useAuiState(
    (s) => activeSessionCustom(s.threadListItem, s.threads.threadItems)?.sideChatId ?? null,
  );
  const openSideChat = useOpenSideChat();
  const inFront = useChatTabInFront(sideChatId);
  const controller = useSideChatController(sideChatId);
  const state = useOptionalControllerState(controller);
  const isRunning = state != null && isRunningFromState(state);
  const computer = useChatComputer(sideChatId ?? undefined);
  const isWaiting = (state != null && hasPendingGate(state)) || computer.notice?.kind === 'waiting';

  if (parentChatId == null || itemStatus !== 'regular') return null;

  const status: Status = sideChatId == null ? 'none' : isWaiting ? 'waiting' : isRunning ? 'running' : 'idle';
  const action = sideChatId == null ? 'Open side chat' : inFront ? 'Hide side chat' : 'Show side chat';
  const label = status === 'waiting' ? 'Side chat needs you' : action;

  function toggle() {
    if (!parentChatId) return;
    if (sideChatId == null) void openSideChat(parentChatId, false);
    else if (inFront) closeChatTab(sideChatId);
    else openSideChatTab(sideChatId);
  }
  if (menu)
    return (
      <ContextMenuItem onSelect={toggle}>
        <ChatsIcon />
        {label}
      </ContextMenuItem>
    );
  return (
    <Hint label={label}>
      <Button
        data-testid={`side-chat-toggle-${parentChatId}`}
        data-side-chat-status={status}
        aria-label={label}
        aria-pressed={inFront}
        variant="ghost"
        size="icon-sm"
        className={
          !collapse || isRunning || isWaiting
            ? 'hover:bg-sidebar-accent'
            : 'hover:bg-sidebar-accent @max-[26rem]/trailing:hidden'
        }
        onClick={toggle}
      >
        <ChatsIcon className={STATUS_TONE[status]} />
      </Button>
    </Hint>
  );
}
