/**
 * The session row's one line: title, then a single trailing value. Everything
 * else the row used to carry (branch, PRs, tags, provider) is in its hover card.
 */
import type { ReactNode } from 'react';
import { FadeLabel } from '@/components/ui/fade-label';
import { cn } from '@/lib/utils';
import { moveMark, useMove } from '../session-moves/moves';
import { sessionKey } from '../projects/project-tree';
import { runningTitle, SessionRowTrailing } from './SessionRowStatus';
import type { SessionCustom, SessionItem } from './view-model/chat-to-thread-custom';
import { sessionStatus } from './view-model/session-status';

/** What assistive tech hears after the project; the trailing value draws the unread dot. */
function rowFlags(custom: SessionCustom, unread: boolean): string[] {
  return [
    ...(custom.pinned ? ['pinned'] : []),
    ...(unread ? ['unread'] : []),
    ...(custom.worktreeMissing ? ['worktree missing'] : []),
    ...(custom.transcriptMissing ? ['transcript missing'] : []),
  ];
}

interface RowBodyProps {
  item: SessionItem;
  title: string;
  unread: boolean;
  offline: boolean;
  unsent?: boolean;
  /** Listed under the session it was forked from. */
  fork?: boolean;
  projectName?: string;
  renameSlot: ReactNode | null;
  failed?: boolean;
  actionsSlot: ReactNode;
}

export function RowBody(props: RowBodyProps) {
  const { item, title, unread, offline, fork, failed, unsent, projectName, renameSlot, actionsSlot } = props;
  const { custom } = item;
  const move = moveMark(useMove(item.remoteId ?? item.id));
  const status = move === 'stopped' ? 'needs-you' : sessionStatus(custom);
  const project = custom.noProject ? undefined : projectName;
  return (
    <>
      {renameSlot ?? (
        // No tooltip on the title: the hover card already carries it in full.
        <FadeLabel
          tooltip={null}
          data-testid="sessions-row-title"
          data-unread={unread || undefined}
          className={cn(
            'flex-1',
            runningTitle({ state: status, offline, move }),
            fork ? 'text-meta' : 'text-body',
            offline && 'text-muted-foreground',
            !offline &&
              (unread || status === 'needs-you'
                ? 'text-sidebar-foreground'
                : fork
                  ? 'text-muted-foreground'
                  : 'text-ink-secondary'),
            !offline && 'group-data-active/menu-item:text-sidebar-foreground',
          )}
        >
          {title}
        </FadeLabel>
      )}
      <span className="sr-only">{`, ${[project ?? 'No project', ...rowFlags(custom, unread)].join(', ')},`}</span>
      <SessionRowTrailing
        runsInTitle
        actions={actionsSlot}
        rowKey={sessionKey(item)}
        waitingReason={custom.waitingReason}
        stoppedBy={custom.stoppedBy}
        failed={failed}
        state={status === 'idle' && unread ? 'unread' : status}
        offline={offline}
        move={move}
        updatedAt={custom.updatedAt}
        moved={custom.moved}
        unsent={unsent}
        projectId={custom.projectId}
      />
    </>
  );
}
