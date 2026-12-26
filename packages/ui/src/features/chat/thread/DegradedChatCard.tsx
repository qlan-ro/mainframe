/**
 * DegradedChatCard — unified recovery card for a degraded chat, rendered in
 * the thread's sticky footer. It covers deleted transcripts, deleted worktrees,
 * and missing project directories. One section renders per cause; a chat can
 * have multiple causes, in which case transcript recovery merges into the
 * working-directory action.
 *
 * ONE recipe for every cause (user decision 2026-08-06): a `fail`
 * `Alert` per cause, then a single row of `Button variant="outline"` actions.
 * The three banners used to differ in chrome, which read as three features.
 */
import { type ReactNode, useState } from 'react';
import { AlertTriangleIcon } from 'lucide-react';
import { useAui } from '@assistant-ui/react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { useChatExtras } from '../runtime/chat-extras';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { stageDiscard, takeDiscard } from '@/features/sessions/runtime/archive-confirm-bridge';
import {
  archiveChat,
  continueChatHere,
  continueChatInProjectRoot,
  discardChat,
  recreateChatWorktree,
} from '@/lib/api/chats';
import { confirmDiscardSession } from '@/features/sessions/sidebar/confirm-discard-session';
import { chatToSessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';
import { askDiscardSideChat } from '@/features/side-chat/confirm-discard-side-chat';
import { unregisterSideChat } from '@/features/side-chat/side-chat-ids';
import { useSideChatScope } from '@/features/side-chat/side-chat-scope';

function MissingPath({ path }: { path: string }) {
  // `break-all`, not `wrap-break-word`: an absolute path is one unbreakable
  // token and the card is narrow, so it must be allowed to break mid-segment.
  return <code className="font-mono text-xs break-all">{path}</code>;
}

function Cause({ title, body }: { title: string; body: ReactNode }) {
  return (
    <Alert variant="fail">
      <AlertTriangleIcon />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>
        <p className="min-w-0">{body}</p>
      </AlertDescription>
    </Alert>
  );
}

type Remedy = 'continue' | 'recreate' | 'root' | 'delete';

export function DegradedChatCard() {
  const extras = useChatExtras();
  const port = useDaemonPort();
  // This card itself adds no scoping: on the main surface `threadListItem`
  // resolves to the active chat's item (the same default binding ChatSurface
  // reads for `s.threadListItem`); in a workspace tab, ChatTabBody rebinds
  // `threadListItem` to that tab's own chat via its AuiProvider before
  // mounting this card, so the same unscoped read resolves to the right item
  // there too — no SessionRowItemScope needed in either case.
  const aui = useAui();
  const sideChatScope = useSideChatScope();
  const [busy, setBusy] = useState<Remedy>();
  const [recreateError, setRecreateError] = useState<string | null>(null);

  const chat = extras?.state.chatConfig ?? null;
  const worktreeMissing = chat?.worktreeMissing ?? false;
  const transcriptMissing = chat?.transcriptMissing ?? false;
  const directoryMissing = chat?.directoryMissing ?? false;
  if (!chat || (!worktreeMissing && !transcriptMissing && !directoryMissing)) return null;
  const chatId = chat.id;

  const run = (remedy: Remedy, action: () => Promise<void>) => {
    setBusy(remedy);
    setRecreateError(null);
    void action()
      .catch((err: unknown) => {
        // Recovery failures surface in the card; the daemon's chat.updated clears it on success.
        setRecreateError(err instanceof Error ? err.message : 'Recovery failed');
      })
      .finally(() => setBusy(undefined));
  };

  return (
    <div data-testid="chat-degraded-card" className="flex w-full min-w-0 flex-col gap-3">
      {transcriptMissing && (
        <Cause
          title="Transcript deleted"
          body={
            worktreeMissing
              ? 'This session’s transcript was deleted from disk by the CLI’s cleanup. Its history can’t be recovered — recover the working directory below and the next message starts a fresh session there.'
              : 'This session’s transcript was deleted from disk by the CLI’s cleanup. Its history can’t be recovered, but you can continue in this chat with a fresh session.'
          }
        />
      )}
      {worktreeMissing && (
        <Cause
          title="Worktree deleted"
          body={
            chat.worktreePath ? (
              <>
                The worktree for this session <MissingPath path={chat.worktreePath} /> was deleted.
              </>
            ) : (
              'The worktree for this session was deleted.'
            )
          }
        />
      )}
      {directoryMissing && chat.worktreePath == null && (
        <Cause
          title="Project directory missing"
          body={
            chat.missingDirectoryPath ? (
              <>
                The project directory <MissingPath path={chat.missingDirectoryPath} /> is missing. Mainframe kept this
                session and its history, but sending is unavailable until the directory is restored.
              </>
            ) : (
              'The project directory for this session is missing. Mainframe kept the session and its history, but sending is unavailable until the directory is restored.'
            )
          }
        />
      )}

      {recreateError != null && (
        <p data-testid="chat-degraded-error" className="text-xs text-fail">
          {recreateError}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {transcriptMissing && !worktreeMissing && !directoryMissing && (
          <Button
            data-testid="chat-degraded-continue"
            variant="outline"
            busy={busy === 'continue'}
            disabled={busy !== undefined}
            onClick={() => run('continue', () => continueChatHere(port, chatId))}
          >
            Continue here
          </Button>
        )}
        {worktreeMissing && recreateError == null && (
          <Button
            data-testid="chat-degraded-recreate-worktree"
            variant="outline"
            busy={busy === 'recreate'}
            disabled={busy !== undefined}
            onClick={() => run('recreate', () => recreateChatWorktree(port, chatId))}
          >
            Recreate worktree
          </Button>
        )}
        {worktreeMissing && (
          <Hint label="The agent will run in the main checkout; uncommitted worktree work is not recovered.">
            <Button
              data-testid="chat-degraded-project-root"
              variant="outline"
              busy={busy === 'root'}
              disabled={busy !== undefined}
              onClick={() => run('root', () => continueChatInProjectRoot(port, chatId))}
            >
              Continue in project root
            </Button>
          </Hint>
        )}
        <Button
          data-testid="chat-degraded-delete"
          variant="outline"
          busy={busy === 'delete'}
          disabled={busy !== undefined}
          // A temporary chat 409s on archive (todo #346), so it is discarded
          // through aui's delete(): calling discardChat directly would leave a
          // stale local entry behind (a ghost row). Archive self-heals on the
          // next reload, since an archived chat stays listed.
          //
          // Inside a SideChatScope, `aui.threadListItem` is unbound (see
          // side-chat-scope.tsx) and still resolves to the PARENT's item from
          // the extended root, so aui's delete() would archive the parent
          // instead of this side chat. Route through `discardChat` directly —
          // the same route the panel header's own close button uses — and
          // unregister the id (todo #344).
          onClick={() =>
            run('delete', async () => {
              if (sideChatScope != null) {
                if (await askDiscardSideChat(() => discardChat(port, chatId))) unregisterSideChat(chatId);
                return;
              }
              if (!chat.temporary) {
                await archiveChat(port, chatId, false);
                return;
              }
              if (!(await confirmDiscardSession(chatToSessionItem(chat)))) return;
              stageDiscard(chatId);
              try {
                await aui.threadListItem.delete();
              } finally {
                takeDiscard(chatId); // clears a leaked flag if aui threw before the adapter consumed it
              }
            })
          }
          className="text-destructive"
        >
          Delete chat
        </Button>
      </div>
    </div>
  );
}
