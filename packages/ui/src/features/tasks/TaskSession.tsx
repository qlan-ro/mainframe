import { useSessionRequest } from '../needs-you/use-session-request';
import { useState } from 'react';
import { useAui } from '@assistant-ui/react';
import { Button } from '@/components/ui/button';
import { openSessionById } from '@/lib/session-nav';
import { mfToast } from '@/lib/toast';
import { useUnreadStore } from '@/store/unread-store';
import { useThreadItems } from '../sessions/runtime/use-thread-items';
import { threadItemsToSessionItems } from '../sessions/view-model/chat-to-thread-custom';
import { useKnownDaemonPort } from '../sessions/runtime/daemon-port-context';
import { sessionStatus } from '../sessions/view-model/session-status';
import { useOpenNewThreadDraft } from '../sessions/new-thread/use-open-new-thread-draft';
import { StateWord } from '../shared/StateWord';
import { rememberSession, taskKey, useTaskSessions } from './task-sessions';

export function SessionLink({ id, close }: { id: string; close?: () => void }) {
  const request = useSessionRequest(id);
  const entry = useThreadItems().find((item) => item.remoteId === id);
  const item = entry && threadItemsToSessionItems([entry])[0];
  const unread = useUnreadStore((s) => s.unread.has(id));
  const status = item?.custom && sessionStatus(item.custom);
  return (
    <Button
      variant="ghost"
      size="xs"
      data-testid={`task-open-session-${id}`}
      onClick={(event) => {
        event.stopPropagation();
        if (openSessionById(id)) close?.();
        else mfToast.error('Couldn’t open this session');
      }}
    >
      {status === 'running' ? (
        <StateWord state="working" />
      ) : status === 'needs-you' ? (
        request.state ? (
          <StateWord state={request.state} />
        ) : (
          'Needs you'
        )
      ) : request.failed ? (
        <StateWord state="failed" />
      ) : unread ? (
        'New reply'
      ) : (
        'Open session'
      )}
    </Button>
  );
}

interface Props {
  id: string;
  projectId: string;
  text: string;
  started?: () => Promise<void>;
  detail?: boolean;
  close?: () => void;
}

export function TaskSession(props: Props) {
  const ids = useTaskSessions(props.id);
  const port = useKnownDaemonPort();
  if (port === null) return null;
  if (!props.detail && ids?.[0]) return <SessionLink id={ids[0]} />;
  return (
    <>
      {props.detail && ids?.map((id) => <SessionLink key={id} id={id} close={props.close} />)}
      <StartDraft {...props} />
    </>
  );
}

function StartDraft({ id, projectId, text, started, detail }: Props) {
  const aui = useAui();
  const open = useOpenNewThreadDraft();
  const [busy, setBusy] = useState(false);
  async function start() {
    const key = taskKey(id);
    setBusy(true);
    try {
      let localId: string | undefined;
      await open({
        projectId,
        prefill: text,
        onPrefill: (thread) => {
          localId = thread;
        },
      });
      if (!localId) return;
      const { remoteId } = await aui.threads.item({ id: localId }).initialize();
      rememberSession(key, remoteId);
      await started?.().catch(() => mfToast.error('Session opened. Couldn’t update the task.'));
    } catch {
      mfToast.error('Couldn’t start a session');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Button
      busy={busy}
      size={detail ? 'default' : 'xs'}
      variant={detail ? 'default' : 'ghost'}
      data-testid={`task-start-${id}`}
      onClick={(e) => {
        e.stopPropagation();
        void start();
      }}
    >
      {detail ? 'Start session' : 'Start'}
    </Button>
  );
}
