/**
 * The session row's one line: title, then a single trailing value. Everything
 * else the row used to carry (branch, PRs, tags, provider) is in its hover card.
 */
import type { ReactNode } from 'react';
import { FadeLabel } from '@/components/ui/fade-label';
import { cn } from '@/lib/utils';
import { useActiveWorkerId } from '../projects/placement/worker-client';
import { sessionKey } from '../projects/project-tree';
import { useHasMoved } from '../session-moves/moved-sessions';
import { sessionRef } from './runtime/worker-sessions';
import { SessionRowTrailing } from './SessionRowStatus';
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
  projectName?: string;
  renameSlot: ReactNode | null;
  /** The hover action cluster, revealed inline just before the trailing value. */
  actionsSlot: ReactNode;
}

export function RowBody({ item, title, unread, offline, projectName, renameSlot, actionsSlot }: RowBodyProps) {
  const { custom } = item;
  const status = sessionStatus(custom);
  const workerId = useActiveWorkerId();
  const moved = useHasMoved(workerId, sessionRef(workerId, item).chatId);
  const project = custom.noProject ? undefined : projectName;
  return (
    <>
      {renameSlot ?? (
        // No tooltip on the title: the hover card already carries it in full.
        <FadeLabel
          data-testid="sessions-row-title"
          data-unread={unread || undefined}
          className={cn(
            'flex-1 text-body',
            offline && 'text-muted-foreground',
            !offline && (unread || status === 'needs-you' ? 'text-sidebar-foreground' : 'text-ink-secondary'),
            !offline && 'group-data-active/menu-item:text-sidebar-foreground',
          )}
        >
          {title}
        </FadeLabel>
      )}
      <span className="sr-only">{`, ${[project ?? 'No project', ...rowFlags(custom, unread)].join(', ')},`}</span>
      {/* Actions sit in front of the trailing value, which stays put — the
          truncating title is what gives way on hover. On a row too narrow for
          both, the value yields instead, so the title keeps its room. */}
      {actionsSlot}
      <SessionRowTrailing
        rowKey={sessionKey(item)}
        state={status === 'idle' && unread ? 'unread' : status}
        offline={offline}
        updatedAt={custom.updatedAt}
        moved={moved}
        yieldsToActions={actionsSlot != null}
      />
    </>
  );
}
