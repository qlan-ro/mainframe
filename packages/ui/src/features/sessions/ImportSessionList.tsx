/**
 * Step 2 of the import flow: the project's importable transcripts.
 *
 * Importing writes a chat daemon-side, so the thread list is reloaded rather
 * than patched locally — the daemon is the source of truth for what exists —
 * and the dialog closes on the first success, since one import is the whole
 * errand.
 */
import { StateRow } from '@/features/shared/StateRow';
import { useCallback, useState } from 'react';
import { useAui } from '@assistant-ui/react';
import { ChevronLeftIcon } from 'lucide-react';
import type { ExternalSession } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { refreshChats } from './ws/refresh-chats';
import { importExternalSession } from '@/lib/api/external-sessions';
import { DialogRowList } from './DialogRowList';
import { ExternalSessionRow } from './ExternalSessionRow';
import { useExternalSessions, type ExternalSessionsState } from './use-external-sessions';

interface ImportRowsProps extends ExternalSessionsState {
  projectPath: string | undefined;
  importing: string | null;
  failed: { id: string; reason: string } | null;
  onImport: (session: ExternalSession) => void;
}

function ImportRows({
  sessions,
  loading,
  error,
  hasMore,
  sentinelRef,
  retry,
  moreFailed,
  retryMore,
  projectPath,
  importing,
  failed,
  onImport,
}: ImportRowsProps) {
  if (loading) {
    return <StateRow state="loading" message="Loading sessions…" onRetry={retry} testId="sessions-import-retry" />;
  }

  if (error !== null) {
    return (
      <StateRow
        state="failed"
        message="Couldn’t load the sessions"
        reason={error}
        onRetry={retry}
        testId="sessions-import-retry"
      />
    );
  }

  if (sessions.length === 0) {
    return <StateRow state="empty" message="No session outside Mainframe was found for this project." />;
  }

  return (
    <DialogRowList
      items={sessions}
      itemKey={(session) => session.sessionId}
      renderItem={(session) => (
        <ExternalSessionRow
          session={session}
          projectPath={projectPath}
          importing={importing}
          error={failed?.id === session.sessionId ? failed.reason : undefined}
          onImport={onImport}
        />
      )}
      footer={
        hasMore ? (
          <div ref={sentinelRef} data-testid="sessions-import-load-more">
            {moreFailed ? (
              <StateRow
                state="failed"
                message="Couldn’t load more sessions"
                reason="The worker didn’t answer"
                onRetry={retryMore}
                testId="sessions-import-more-retry"
              />
            ) : (
              <StateRow
                state="loading"
                message="Loading more sessions…"
                onRetry={retryMore}
                testId="sessions-import-more-retry"
              />
            )}
          </div>
        ) : undefined
      }
    />
  );
}

interface ImportSessionListProps {
  port: number;
  projectId: string;
  projectPath: string | undefined;
  onDone: () => void;
  /** Absent when a project filter chose the project — there is nothing to go back to. */
  onBack?: () => void;
}

export function ImportSessionList({ port, projectId, projectPath, onDone, onBack }: ImportSessionListProps) {
  const aui = useAui();
  const page = useExternalSessions(port, projectId);
  const [importing, setImporting] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ id: string; reason: string } | null>(null);

  const handleImport = useCallback(
    async (session: ExternalSession) => {
      if (importing !== null) return;
      setImporting(session.sessionId);
      setFailed(null);
      try {
        const chat = await importExternalSession(port, projectId, {
          sessionId: session.sessionId,
          adapterId: session.adapterId,
          name: session.name,
          title: session.firstPrompt?.slice(0, 80),
          createdAt: session.createdAt,
          modifiedAt: session.modifiedAt,
          cwd: session.cwd,
          model: session.model,
        });
        void refreshChats(aui.threads, [chat.id]);
        onDone();
      } catch (e: unknown) {
        console.warn('[v2/ImportSessionList] import failed', e);
        setImporting(null);
        setFailed({ id: session.sessionId, reason: e instanceof Error ? e.message : 'The worker didn’t answer' });
      }
    },
    [port, projectId, importing, aui, onDone],
  );

  return (
    <div className="flex flex-col gap-2">
      {onBack !== undefined && (
        <Button
          data-testid="sessions-import-back"
          variant="ghost"
          size="xs"
          className="-ml-2 self-start"
          onClick={onBack}
        >
          <ChevronLeftIcon />
          Back
        </Button>
      )}
      <ImportRows
        {...page}
        projectPath={projectPath}
        importing={importing}
        failed={failed}
        onImport={(s) => void handleImport(s)}
      />
    </div>
  );
}
