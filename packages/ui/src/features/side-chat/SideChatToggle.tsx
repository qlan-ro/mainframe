'use client';

import { Spinner } from '@/components/ui/spinner';
import { useUnreadStore } from '@/store/unread-store';
import { ChatsIcon } from '@/components/ui/glyphs';
import { useAuiState } from '@assistant-ui/react';
import type { ContextMenuItem } from '@/components/ui/context-menu';
import type { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { activeSessionCustom } from '@/features/sessions/view-model/chat-to-thread-custom';
import { useChatComputer } from '@/features/computer-use/use-computer';
import { closeChatTab, useChatTabInFront } from '@/features/workspace-chat/conversation-tabs';
import { useOpenSideChat } from './use-open-side-chat';
import { openSideChatTab } from './use-side-chat-tab';
import { useActiveWorkerId } from '../projects/placement/worker-client';
import { useIsDeleted } from '../undo-delete/pending';
import {
  hasPendingGate,
  isRunningFromState,
  useOptionalControllerState,
  useSideChatController,
} from './use-side-chat-controller';

type Status = 'none' | 'idle' | 'running' | 'waiting';

const STATUS_TONE: Record<Status, string> = {
  none: 'text-muted-foreground group-hover/button:text-foreground',
  idle: 'text-muted-foreground',
  running: 'text-primary',
  waiting: 'text-warning',
};

function useSideToggle() {
  // A session started in this run keeps its local id as the item's id; the daemon knows it by `remoteId`.
  const parentChatId = useAuiState((s) => s.threadListItem?.remoteId ?? s.threadListItem?.id ?? null);
  const itemStatus = useAuiState((s) => s.threadListItem?.status);
  const known = useAuiState((s) => activeSessionCustom(s.threadListItem, s.threads.threadItems)?.sideChatId ?? null);
  const discarded = useIsDeleted('side-chat');
  const worker = useActiveWorkerId();
  const sideChatId = known && !discarded(worker, known) ? known : null;
  const openSideChat = useOpenSideChat();
  const inFront = useChatTabInFront(sideChatId);
  const controller = useSideChatController(sideChatId);
  const state = useOptionalControllerState(controller);
  const isRunning = state != null && isRunningFromState(state);
  const computer = useChatComputer(sideChatId ?? undefined);
  const isWaiting = (state != null && hasPendingGate(state)) || computer.notice?.kind === 'waiting';

  const unread = useUnreadStore((s) => !!sideChatId && s.unread.has(sideChatId));
  if (parentChatId == null || itemStatus !== 'regular') return null;

  const status: Status = sideChatId == null ? 'none' : isWaiting ? 'waiting' : isRunning ? 'running' : 'idle';
  const action = sideChatId == null ? 'Open side chat' : inFront ? 'Hide side chat' : 'Show side chat';
  const label = status === 'waiting' ? 'Side chat needs you' : unread ? 'New side chat answer' : action;

  function toggle() {
    if (!parentChatId) return;
    if (sideChatId == null) void openSideChat(parentChatId, false);
    else if (inFront) closeChatTab(sideChatId);
    else openSideChatTab(sideChatId);
  }
  return { toggle, status, label, parentChatId, inFront, unread, isRunning, isWaiting };
}

interface SideChatToggleProps {
  /** The item of the menu it stands in. Without one it is a title bar button. */
  menuItem?: typeof ContextMenuItem | typeof DropdownMenuItem;
  collapse?: boolean;
}

export function SideChatToggle({ menuItem: MenuItem, collapse = false }: SideChatToggleProps = {}) {
  const action = useSideToggle();
  if (!action) return null;
  const { toggle, status, label, parentChatId, inFront, unread, isRunning, isWaiting } = action;
  if (MenuItem)
    return (
      <MenuItem data-testid="session-menu-side-chat" onSelect={toggle}>
        <ChatsIcon />
        {label}
      </MenuItem>
    );
  return (
    <Hint label={label}>
      <Button
        data-testid={`side-chat-toggle-${parentChatId}`}
        data-side-chat-status={status}
        aria-label={label}
        aria-pressed={inFront}
        variant="ghost"
        size={isWaiting ? 'sm' : 'icon-sm'}
        className={
          !collapse || isRunning || isWaiting || unread
            ? 'hover:bg-sidebar-accent'
            : 'hover:bg-sidebar-accent @max-[26rem]/trailing:hidden'
        }
        onClick={toggle}
      >
        <span className="relative">
          {status === 'running' ? (
            <Spinner aria-hidden role="presentation" className="text-primary" />
          ) : (
            <ChatsIcon className={inFront && !isWaiting ? 'text-primary' : STATUS_TONE[status]} />
          )}
          {unread && <span className="absolute -right-1 -top-1 size-1.5 rounded-full bg-primary" />}
        </span>
        {isWaiting && <span className="text-warning">Needs you</span>}
      </Button>
    </Hint>
  );
}
