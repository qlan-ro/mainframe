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
import { type ReactNode, useEffect, useState } from 'react';
import { AlertTriangleIcon } from 'lucide-react';
import { useAui } from '@assistant-ui/react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { useChatExtras } from '../runtime/chat-extras';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { stageDiscard, takeDiscard } from '@/features/sessions/runtime/archive-confirm-bridge';
import { readClaudeChats } from '@/lib/api/disk';
import { openSettings } from '@/features/settings/open-settings';
import { keptAlways, keptFor } from '@/features/settings/panes/general/claude-chats';
import { archiveChat, continueChatHere, continueChatInProjectRoot, recreateChatWorktree } from '@/lib/api/chats';
import { confirmDiscardSession } from '@/features/sessions/sidebar/confirm-discard-session';
import { chatToSessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';
import { discardSideChat } from '@/features/side-chat/discard-side-chat';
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

/** What Claude's own rule is now, for a chat it deleted. */
function useClaudeRule(port: number, active: boolean) {
  const [days, set] = useState<number>();
  useEffect(() => {
    if (!active) return;
    let live = true;
    void readClaudeChats(port).then(
      ({ keepDays }) => live && set(keepDays),
      (error: unknown) => console.warn('[DegradedChatCard]', error),
    );
    return () => {
      live = false;
    };
  }, [port, active]);
  return days;
}

function whyGone(adapterId: string, kept: number | undefined) {
  if (adapterId !== 'claude') return 'This session’s transcript was deleted from disk by the CLI’s cleanup.';
  if (kept === undefined) return 'Claude deletes a chat some time after its last use.';
  if (keptAlways(kept)) return 'Claude deleted this chat before it was told to keep them.';
  return `Claude deletes a chat ${keptFor(kept)} after its last use.`;
}

function whatNow(worktreeMissing: boolean, canKeep: boolean) {
  if (worktreeMissing)
    return 'This one can’t come back. Pick a folder below, and your next message starts afresh there.';
  const others = canKeep ? ', and keep other chats longer' : '';
  return `This one can’t come back, but you can continue here with a fresh session${others}.`;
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
  const byClaude = transcriptMissing && chat?.adapterId === 'claude';
  const kept = useClaudeRule(port, byClaude);
  const canKeep = byClaude && !(kept !== undefined && keptAlways(kept));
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
          body={`${whyGone(chat.adapterId, kept)} ${whatNow(worktreeMissing, canKeep)}`}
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
        {canKeep && (
          <Button data-testid="chat-degraded-keep-longer" variant="outline" onClick={() => openSettings('history')}>
            Keep chats longer
          </Button>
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
          // instead of this side chat. It goes the way the tab menu's
          // Discard does (todo #344).
          onClick={() =>
            run('delete', async () => {
              if (sideChatScope != null) {
                discardSideChat(chatId, sideChatScope.parentChatId);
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
