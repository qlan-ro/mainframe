'use client';

/**
 * Under the card, once the session exists (K6, K8): where it runs and its
 * branch, with the changes at the end of the row. No box, just quiet controls.
 * Nothing before the first message (K7). A chat with no composer, read-only or
 * with its directory missing, keeps the strip; where it runs is then `fixed`.
 * Until the session's own record loads, the strip shows what the list knows.
 * A workspace tab has no changes: they open the review panel, which is the chat
 * column's. A bot's conversation starts with who reads it, where teammates could,
 * and a coordinator's has no place to choose and so no changes.
 */
import { useContext, useState } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { MainColumnContext } from '@/features/session-panel/main-column';
import { useDirectBot } from '@/features/projects/bot-directory';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { activeSessionCustom } from '@/features/sessions/view-model/chat-to-thread-custom';
import { useChatExtrasSelector } from '../../runtime/chat-extras';
import { ComposerCardProvider } from '../composer-card-context';
import { AudiencePart } from './AudiencePart';
import { ChangesButton } from './ChangesButton';
import { SessionInputs } from './SessionInputs';
import { SessionLocation, type StripSession } from './SessionLocation';
import { useBotAudience } from './use-bot-audience';

function useListedSession(): StripSession | null {
  const custom = useAuiState((s) => activeSessionCustom(s.threadListItem, s.threads.threadItems));
  const id = useAuiState((s) => s.threadListItem?.remoteId);
  if (!custom || id === undefined) return null;
  const { projectId, temporary, noProject, worktreePath, branchName, baseBranch } = custom;
  return { id, projectId, temporary, noProject, worktreePath, branchName, baseBranch };
}

/** `inside`: in the toolbar of a message box that has no row under it, where only the branch has a name. */
export function BottomStrip({ fixed = false, inside = false }: { fixed?: boolean; inside?: boolean }) {
  const port = useDaemonPort();
  const [strip, setStrip] = useState<HTMLElement | null>(null);
  const chat = useChatExtrasSelector((extras) => extras?.state.chatConfig ?? null);
  const listed = useListedSession();
  const inColumn = useContext(MainColumnContext);
  const session = chat ?? listed;
  const bot = useDirectBot(session?.id);
  const audience = useBotAudience(bot, session?.projectId);
  if (session == null || session.id.startsWith('__LOCALID_')) return null;
  const placed = !bot?.coordinator && (session.temporary || !session.noProject);
  if (!placed && !audience) return null;

  const parts = (
    <>
      {audience && <AudiencePart audience={audience} />}
      {placed && (
        <>
          <SessionLocation session={session} chat={fixed ? null : chat} port={port} hasComposer={!fixed} />
          <SessionInputs chat={chat} />
        </>
      )}
    </>
  );
  if (inside)
    return (
      <div data-testid="composer-bottom-strip" data-inside className="flex max-w-48 min-w-6 items-center">
        {parts}
      </div>
    );
  return (
    <ComposerCardProvider value={strip}>
      <div
        ref={setStrip}
        data-testid="composer-bottom-strip"
        className="@container/composer flex min-h-7.5 min-w-0 shrink-0 items-center gap-0.5 px-2.5 pt-1.5"
      >
        {parts}
        {placed && !session.noProject && inColumn && (
          <ChangesButton port={port} projectId={session.projectId} chatId={session.id} />
        )}
      </div>
    </ComposerCardProvider>
  );
}
