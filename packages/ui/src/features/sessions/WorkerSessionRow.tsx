import { SessionActivity } from './SessionActivity';
import { unseenFailure, useReadMarks } from './read-marks';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card';
/**
 * A session on one of the person's other workers. It looks and works like any
 * other row; its worker is named in the menu and to assistive tech. Nothing can
 * change on a worker that can't be reached, so an offline row only opens.
 */
import { copySessionId } from '@/lib/clipboard/copy-session-id';
import { workerInSentence } from '@/lib/daemon/local-target';
import { useRef, useState, type ReactNode } from 'react';
import { ArchiveIcon, CopyIcon, PencilIcon, PinIcon, PinOffIcon, TagIcon, Trash2Icon } from 'lucide-react';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { FadeLabel } from '@/components/ui/fade-label';
import { SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import { cn } from '@/lib/utils';
import type { LinkedTreeRow } from '../projects/project-tree';
import { useWorkerLabel } from '../projects/placement/use-worker-label';
import { moveMark, useMove } from '../session-moves/moves';
import { sameSession, useIsSelectionElsewhere, useOpening } from './navigation-turn';
import { useColumnGuest, workerRowKey } from './new-thread/column-guest';
import { sessionRef } from './runtime/worker-sessions';
import { RowHoverActions } from './SessionRowHoverActions';
import { SessionRowRename } from './SessionRowRename';
import { runningTitle, SessionRowTrailing } from './SessionRowStatus';
import { archiveWorkerSession, pinWorkerSession, renameWorkerSession } from './sidebar/worker-session-actions';
import { useIsUnsent } from './sidebar/unsent-chats';
import { useTagPopoverTarget } from './tags/use-tag-popover-target';
import type { SessionItem } from './view-model/chat-to-thread-custom';

interface Session {
  workerId: string;
  item: SessionItem;
}

function actionsOf({ workerId, item }: Session) {
  return {
    pin: (pinned: boolean) => void pinWorkerSession(workerId, item, pinned),
    tags: (anchor: DOMRect | null) => useTagPopoverTarget.getState().open(item.id, item.custom.tags, anchor, workerId),
    archive: () => void archiveWorkerSession(workerId, item),
  };
}

interface MenuProps {
  session: Session;
  offline: boolean;
  onRename: () => void;
  children: ReactNode;
}

interface ActionProps {
  item: SessionItem;
  offline: boolean;
  actions: ReturnType<typeof actionsOf>;
  requestRename: () => void;
  point: React.RefObject<DOMRect | null>;
}

function SessionActions({ item, offline, actions, requestRename, point }: ActionProps) {
  const { pinned, temporary, vendorSessionId } = item.custom;
  return (
    <>
      {!offline && !temporary && (
        <ContextMenuItem data-testid="worker-session-ctx-pin" onSelect={() => actions.pin(!pinned)}>
          {pinned ? <PinOffIcon /> : <PinIcon />}
          {pinned ? 'Unpin' : 'Pin'}
        </ContextMenuItem>
      )}
      {!offline && (
        <ContextMenuItem data-testid="worker-session-ctx-rename" onSelect={requestRename}>
          <PencilIcon />
          Rename
        </ContextMenuItem>
      )}
      {!offline && !temporary && (
        // After the menu's own focus restore, which the popover would take for a dismissal.
        <ContextMenuItem
          data-testid="worker-session-ctx-tags"
          onSelect={() => setTimeout(() => actions.tags(point.current), 0)}
        >
          <TagIcon />
          Tags
        </ContextMenuItem>
      )}
      {!offline && (
        <ContextMenuItem data-testid="worker-session-ctx-archive" onSelect={actions.archive}>
          {temporary ? <Trash2Icon /> : <ArchiveIcon />}
          {temporary ? 'Discard' : 'Archive'}
        </ContextMenuItem>
      )}
      {vendorSessionId && (
        <>
          {!offline && <ContextMenuSeparator />}
          <ContextMenuItem
            data-testid="worker-session-ctx-copy-id"
            onSelect={() => void copySessionId(vendorSessionId)}
          >
            <CopyIcon />
            Copy Session ID
          </ContextMenuItem>
        </>
      )}
    </>
  );
}

function Menu({ session, offline, onRename, children }: MenuProps) {
  const { item, workerId } = session;
  const label = useWorkerLabel(workerId);
  const actions = actionsOf(session);
  const point = useRef<DOMRect | null>(null);
  const renaming = useRef(false);
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild onContextMenu={(e) => (point.current = new DOMRect(e.clientX, e.clientY, 0, 0))}>
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent
        className="w-44"
        onCloseAutoFocus={(e) => {
          if (!renaming.current) return;
          // The rename field has the focus now; the menu must not take it back.
          e.preventDefault();
          renaming.current = false;
          onRename();
        }}
      >
        <ContextMenuLabel className="text-meta font-normal text-muted-foreground">
          <FadeLabel>{label + (offline ? ' is offline' : '')}</FadeLabel>
        </ContextMenuLabel>
        <SessionActions
          {...{ item, offline, actions, point }}
          requestRename={() => {
            renaming.current = true;
          }}
        />
      </ContextMenuContent>
    </ContextMenu>
  );
}

function useIsPicked(session: Session): boolean {
  const ref = sessionRef(session.workerId, session.item);
  const elsewhere = useIsSelectionElsewhere(ref.chatId);
  const opening = useOpening((s) => sameSession(s.session, ref)) && !elsewhere;
  return useColumnGuest()?.row === workerRowKey(ref.workerId, ref.chatId) || opening;
}

interface RowProps {
  session: Session;
  row: LinkedTreeRow;
  state: LinkedTreeRow['state'];
  move: ReturnType<typeof moveMark>;
  renaming: boolean;
}

function WorkerTitle({
  session,
  row,
  renaming,
  setRenaming,
  state,
  move,
  label,
}: RowProps & { setRenaming: (value: boolean) => void; label: string }) {
  const { workerId, item } = session;
  return renaming ? (
    <SessionRowRename
      initialTitle={row.title}
      onCommit={(title) => {
        setRenaming(false);
        void renameWorkerSession(workerId, item, title);
      }}
      onCancel={() => setRenaming(false)}
    />
  ) : (
    <FadeLabel
      tooltip={null}
      className={cn(
        'flex-1 text-body',
        runningTitle({ state, offline: row.offline, move }),
        row.offline && 'text-muted-foreground',
        !row.offline &&
          (state === 'unread' || state === 'needs-you' ? 'text-sidebar-foreground' : 'text-ink-secondary'),
        !row.offline && 'group-data-active/menu-item:text-sidebar-foreground',
      )}
    >
      {label}
    </FadeLabel>
  );
}

function WorkerStatus({ session, row, state, move, renaming, showActions }: RowProps & { showActions: boolean }) {
  const { workerId, item } = session;
  const failed = useReadMarks((marks) => unseenFailure(marks, item, workerId));
  const actions = actionsOf(session);
  const unsent = useIsUnsent(item.id, workerId);
  return (
    <SessionRowTrailing
      runsInTitle
      actions={
        row.offline ? undefined : showActions && !renaming ? (
          <RowHoverActions
            pinned={item.custom.pinned}
            temporary={item.custom.temporary}
            onPin={() => actions.pin(true)}
            onUnpin={() => actions.pin(false)}
            onArchive={actions.archive}
          />
        ) : null
      }
      rowKey={row.key}
      failed={failed}
      unsent={unsent}
      waitingReason={item.custom.waitingReason}
      stoppedBy={item.custom.stoppedBy}
      state={state}
      move={move}
      offline={row.offline}
      updatedAt={row.updatedAt}
      moved={item.custom.moved}
      projectId={item.custom.projectId}
    />
  );
}

export function WorkerSessionRow({ row, session, title }: { row: LinkedTreeRow; session: Session; title: string }) {
  const { item, workerId } = session;
  const label = useWorkerLabel(workerId);
  const [focused, setFocused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const picked = useIsPicked(session);
  const move = moveMark(useMove(item.remoteId ?? item.id, workerId));
  const state = move === 'stopped' ? 'needs-you' : row.state;
  const where = `on ${workerInSentence(label)}${item.custom.pinned ? ', pinned' : ''}`;
  return (
    <Menu session={session} offline={row.offline} onRename={() => setRenaming(true)}>
      <SidebarMenuItem
        className="@container/row rounded-md"
        data-chat-id={item.id}
        data-active={picked || undefined}
        onFocus={() => setFocused(true)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false);
        }}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      >
        <HoverCard>
          <HoverCardTrigger asChild>
            <SidebarMenuButton
              size="sm"
              className="overflow-visible py-0 pr-2! pl-2 hover:bg-sidebar-accent group-data-active/menu-item:bg-chrome-selected! group-data-active/menu-item:hover:bg-chrome-selected!"
              data-testid={`worker-session-${workerId}-${item.id}`}
              onClick={row.open}
            >
              <WorkerTitle {...{ session, row, renaming, setRenaming, state, move }} label={title} />
              <span className="sr-only">{`, ${where},`}</span>
              <WorkerStatus
                {...{ session, row, state, move, renaming }}
                showActions={(hovered || focused) && !row.offline}
              />
            </SidebarMenuButton>
          </HoverCardTrigger>
          <HoverCardContent side="right" align="start">
            <p className="line-clamp-2 break-words text-body">{title}</p>
            {row.offline ? (
              <p className="text-meta text-muted-foreground">{label} is offline</p>
            ) : (
              <SessionActivity custom={item.custom} unread={row.state === 'unread'} />
            )}
          </HoverCardContent>
        </HoverCard>
      </SidebarMenuItem>
    </Menu>
  );
}
