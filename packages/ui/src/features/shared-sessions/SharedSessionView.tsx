import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import { Split } from 'lucide-react';
import type { CloudShare } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useUiPrefs } from '@/store/ui-prefs';
import { GuestHeader } from '../chat/thread/GuestHeader';
import { TRANSCRIPT_WIDTH_VAR } from '../chat/thread/TranscriptWidthHandle';
import { ActionIcon } from '../session-actions/ActionIcon';
import { DeviceNotice, FollowNotice } from './FollowNotice';
import { SharedTranscript } from './SharedTranscript';
import { shareTitle, type FollowPort, type SharedFrame } from './types';
import { useFollowSession } from './use-follow-session';

export interface SharedSessionViewProps {
  port: FollowPort;
  share: CloudShare;
  /** The local copy of the project it is shared in. */
  projectId: string;
  /** The sharer's name, once the project's members are known. */
  owner?: string;
  /** Opens the private fork this person already made of the session. */
  onOpenFork?: () => void;
}

type Follow = ReturnType<typeof useFollowSession>;

function ForkAction({ follow }: { follow: Follow }) {
  const { frame, forking, canFork, writing } = follow;
  let reason: string | undefined;
  if (forking) reason = 'Forking…';
  else if (!frame) reason = 'You can fork once the conversation is open';
  else if (!canFork) reason = 'You can fork once the first reply is finished';
  return (
    <ActionIcon
      label="Fork privately"
      reason={reason}
      hint={writing ? 'Fork privately. Copies everything up to the last finished reply' : undefined}
      testId="shared-session-fork"
      onClick={() => void follow.fork()}
    >
      <Split className="rotate-90" />
    </ActionIcon>
  );
}

type HeaderProps = Pick<SharedSessionViewProps, 'share' | 'owner' | 'projectId'> & { follow: Follow };

function Header({ follow, share, owner, projectId }: HeaderProps) {
  const { frame, absence } = follow;
  const over = absence === 'ended' || absence === 'changed' || absence === 'removed';
  const listed = over ? 'Shared session' : shareTitle(share);
  const access = owner ? `Shared by ${owner} · Read-only` : 'Read-only';
  return (
    <GuestHeader
      kind="session"
      projectId={projectId}
      name={frame ? frame.title || 'Untitled session' : listed}
      note={over ? 'No longer available' : access}
    >
      {frame && (
        <span
          className="inline-flex shrink-0 items-center gap-1.5 px-1 text-meta text-live"
          data-testid="shared-session-live"
        >
          <span className="size-1.5 rounded-full bg-live" aria-hidden="true" />
          Live
        </span>
      )}
      {!over && <ForkAction follow={follow} />}
    </GuestHeader>
  );
}

function ForkNotice({ onOpen }: { onOpen: () => void }) {
  return (
    <div
      className="flex shrink-0 items-center gap-3 border-b border-(--pane-line) bg-muted/40 px-4 py-1.5 text-sm"
      data-testid="shared-session-forked"
    >
      <Split className="size-4 shrink-0 rotate-90 text-muted-foreground" aria-hidden="true" />
      <span className="min-w-0 flex-1">You have a private fork of this session.</span>
      <Button size="xs" variant="outline" data-testid="shared-session-open-fork" onClick={onOpen}>
        Open fork
      </Button>
    </div>
  );
}

const NEAR_END = 48;

/** Keeps the newest message in view until the reader scrolls up. */
function useStayAtEnd(frame: SharedFrame) {
  const ref = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  useLayoutEffect(() => {
    if (ref.current && atEnd.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [frame]);
  const onScroll = () => {
    const el = ref.current;
    if (el) atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_END;
  };
  return { ref, onScroll };
}

function Conversation({ frame, follow, owner }: { frame: SharedFrame; follow: Follow; owner?: string }) {
  const width = useUiPrefs((s) => s.transcriptWidth);
  return (
    <div
      {...useStayAtEnd(frame)}
      tabIndex={0}
      role="region"
      aria-label="Shared conversation"
      style={{ [TRANSCRIPT_WIDTH_VAR]: `${width}px` } as CSSProperties}
      className="min-h-0 flex-1 overflow-auto focus-visible:focus-line-inset"
    >
      <div className="mx-auto w-full max-w-(--mf-transcript-width) px-5 py-4">
        <SharedTranscript rows={frame.rows} sender={owner ?? 'Teammate'} />
        {follow.writing && (
          <p role="status" className="flex items-center gap-2 pt-4 text-sm text-muted-foreground">
            <Spinner role="presentation" aria-label={undefined} className="size-3.5" />
            Working…
          </p>
        )}
      </div>
    </div>
  );
}

export function SharedSessionView({ port, share, projectId, owner, onOpenFork }: SharedSessionViewProps) {
  const follow = useFollowSession(port, share);
  const { frame, absence, forkError } = follow;
  return (
    <section
      aria-label="Shared session"
      data-testid="shared-session"
      className="flex min-h-0 min-w-0 flex-1 flex-col bg-background text-foreground"
    >
      <Header follow={follow} share={share} owner={owner} projectId={projectId} />
      {onOpenFork && <ForkNotice onOpen={onOpenFork} />}
      {forkError && (
        <Alert variant="fail" className="m-3 w-auto shrink-0" data-testid="shared-session-fork-error">
          <AlertDescription>{forkError}</AlertDescription>
        </Alert>
      )}
      {frame && <Conversation frame={frame} follow={follow} owner={owner} />}
      {typeof absence === 'string' && <FollowNotice status={absence} owner={owner} />}
      {absence && typeof absence === 'object' && (
        <DeviceNotice key={absence.code} refusal={absence} owner={owner} onTrust={follow.trust} />
      )}
    </section>
  );
}
