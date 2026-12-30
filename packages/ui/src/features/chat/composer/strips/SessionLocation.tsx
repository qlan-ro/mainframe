import { FadeName } from '@/features/chat/parts/FadeName';
import { FadeLabel } from '@/components/ui/fade-label';
import { useContext, useRef, useState } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { FolderGit2, Lock, Monitor, Server, Timer } from 'lucide-react';
import type { Chat } from '@qlan-ro/mainframe-types';
import { BranchPopover } from '@/features/git/BranchPopover';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { useDisplayBranch } from '@/features/sessions/use-display-branch';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { cn } from '@/lib/utils';
import { ConversationVisibility } from '../../runtime/conversation-visibility';
import { ComposerHint } from '../composer-card-context';
import { useComposerHandoff } from '../use-composer-handoff';
import { WorktreePopover } from '../config-toolbar/WorktreePopover';
import { BOTTOM_STRIP_BUTTON } from './strip-chrome';

/** A temporary session has no worktree to move to, and the choice is fixed at creation. */
function TemporaryPart() {
  return (
    <ComposerHint label="Fixed when the session was created">
      <button
        type="button"
        data-testid="composer-temporary"
        aria-disabled
        aria-label="Temporary, deleted when closed. Fixed when the session was created"
        className={cn(BOTTOM_STRIP_BUTTON, 'cursor-default hover:bg-transparent')}
      >
        <Timer className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <FadeName>
          <span className="font-medium">Temporary</span>
          <span className="@max-[400px]/composer:hidden"> · deleted when closed</span>
        </FadeName>
        <Lock className="size-3 shrink-0 text-muted-foreground" aria-hidden />
      </button>
    </ComposerHint>
  );
}

const directoryName = (path: string): string => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

const STRIP_FOCUS = 'focus-visible:bg-sidebar-accent focus-visible:focus-line-inset';
const STRIP_OPEN = 'bg-chrome-press hover:bg-chrome-press focus-visible:bg-chrome-press';

const WHERE_BUTTON = 'ml-[3px] shrink-0 px-[3px] @max-[400px]/composer:ml-0 @max-[400px]/composer:px-1.5';

/** A control only with the session's own record: the list's is not enough to move it. */
function WherePart({
  session,
  chat,
  branch,
  baseBranch,
  onOpen,
}: {
  session: StripSession;
  chat: Chat | null;
  branch?: string;
  baseBranch?: string;
  onOpen?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const hasMessages = useAuiState((s) => s.thread.messages.length > 0);
  const busy = useAuiState((s) => s.thread.isRunning);
  const { projectPath } = useActiveIdentity();
  const isolated = session.worktreePath != null;
  const path = session.worktreePath ?? projectPath;
  const directory = path && directoryName(path);
  const worker = getActiveDaemon();
  const remote = worker.kind === 'remote';
  const Icon = isolated ? FolderGit2 : remote ? Server : Monitor;
  const place = isolated ? 'Worktree' : remote ? worker.label : 'Your folder';
  const location = isolated ? 'Runs in a worktree' : 'Runs in your folder';
  const runsIn = [remote ? `Runs on ${worker.label}${isolated ? ' in a worktree' : ''}` : location, directory]
    .filter(Boolean)
    .join(', ');
  const content = (
    <>
      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <FadeName className="max-w-40 font-medium @max-[400px]/composer:hidden in-data-inside:hidden">
        {remote && isolated ? `${worker.label} · Worktree` : place}
      </FadeName>
    </>
  );
  if (!chat) {
    return (
      <ComposerHint label={path ?? runsIn}>
        <span
          role="note"
          data-testid="composer-where"
          aria-label={runsIn}
          className={cn(BOTTOM_STRIP_BUTTON, WHERE_BUTTON, 'hover:bg-transparent')}
        >
          {content}
        </span>
      </ComposerHint>
    );
  }
  return (
    <WorktreePopover
      chat={chat}
      branch={branch}
      baseBranch={baseBranch}
      hasMessages={hasMessages}
      busy={busy}
      hint={path ?? runsIn}
      open={open}
      onOpenChange={(next) => {
        if (next) onOpen?.();
        setOpen(next);
      }}
    >
      <button
        type="button"
        data-testid="composer-worktree-trigger"
        data-isolated={isolated || undefined}
        aria-label={`${runsIn}. ${isolated ? 'Worktree options' : 'Move to a worktree'}`}
        className={cn(BOTTOM_STRIP_BUTTON, WHERE_BUTTON, STRIP_FOCUS, open && STRIP_OPEN)}
      >
        {content}
      </button>
    </WorktreePopover>
  );
}

function BranchPart({
  session,
  port,
  branch,
  baseBranch,
  hasComposer,
  refetch,
}: {
  session: StripSession;
  port: number;
  branch?: string;
  baseBranch?: string;
  hasComposer: boolean;
  refetch: () => void;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const composer = useComposerHandoff(button);
  if (!branch) return null;
  const label = baseBranch ? `${branch} from ${baseBranch}` : branch;
  return (
    <>
      <span
        aria-hidden
        className={cn(
          'shrink-0 text-small text-ink-secondary @max-[400px]/composer:hidden in-data-inside:hidden',
          session.temporary ? 'mr-px' : '-mx-[1.5px]',
        )}
      >
        ·
      </span>
      <BranchPopover
        port={port}
        projectId={session.projectId}
        chatId={session.id}
        open={open}
        onOpenChange={setOpen}
        onBranchChanged={refetch}
        agentComposer={hasComposer ? composer : undefined}
      >
        <button
          ref={button}
          type="button"
          data-testid="composer-branch"
          aria-label={`Branch ${label}. Manage branches`}
          className={cn(BOTTOM_STRIP_BUTTON, 'px-[3px] @max-[400px]/composer:px-1.5', STRIP_FOCUS, open && STRIP_OPEN)}
        >
          <FadeLabel className="font-mono text-caption/[1.45]">{label}</FadeLabel>
        </button>
      </BranchPopover>
    </>
  );
}

/** What the strip needs of the session, from its own record or, until that loads, from the session list's. */
export type StripSession = Pick<
  Chat,
  'id' | 'projectId' | 'temporary' | 'noProject' | 'worktreePath' | 'branchName' | 'baseBranch'
>;

interface SessionLocationProps {
  session: StripSession;
  chat: Chat | null;
  port: number;
  /** False for a chat that can only be read. */
  hasComposer: boolean;
}

/** Where the session runs and its branch. */
export function SessionLocation({ session, chat, port, hasComposer }: SessionLocationProps) {
  const visible = useContext(ConversationVisibility);
  const hasRecordedBase = Boolean(session.worktreePath && session.baseBranch);
  const { branch, liveBranch, refetch } = useDisplayBranch({
    port,
    projectId: session.projectId,
    chatId: session.id,
    branchName: session.branchName,
    isWorktree: session.worktreePath != null,
    noProject: session.noProject,
    worktreePath: session.worktreePath,
    hasRecordedBase,
    visible,
  });
  const baseBranch =
    session.worktreePath && branch && liveBranch === session.branchName ? session.baseBranch : undefined;
  return (
    <>
      {session.temporary ? (
        <TemporaryPart />
      ) : (
        <WherePart
          session={session}
          chat={chat}
          branch={branch}
          baseBranch={baseBranch}
          onOpen={visible && hasRecordedBase ? refetch : undefined}
        />
      )}
      {!session.noProject && (
        <BranchPart
          session={session}
          port={port}
          branch={branch}
          baseBranch={baseBranch}
          hasComposer={hasComposer}
          refetch={refetch}
        />
      )}
    </>
  );
}
