import { useSessionRequest } from '../needs-you/use-session-request';
import { useStartingTask, useTaskStart } from './use-task-start';
import { patchDraftConfig } from '../sessions/runtime/draft-config';
import { draftOfRequest } from '../sessions/runtime/new-thread-coordinator';
import type { TaskKey } from '@qlan-ro/mainframe-types';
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
import { useTaskSessions } from './task-sessions';

export function SessionLink({ id, close }: { id: string; close?: () => void }) {
  const entry = useThreadItems().find((item) => item.remoteId === id);
  const item = entry && threadItemsToSessionItems([entry])[0];
  const request = useSessionRequest(id, item?.custom);
  const unread = useUnreadStore((s) => s.unread.has(id));
  const status = item?.custom && sessionStatus(item.custom);
  return (
    <Button
      variant="ghost"
      size="xs"
      data-session-link=""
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
  id: TaskKey;
  projectId: string;
  text: string;
  started?: () => Promise<void>;
  detail?: boolean;
  allowStart?: boolean;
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
      {props.allowStart !== false && <StartDraft {...props} port={port} />}
    </>
  );
}

function StartDraft({ id, projectId, text, started, detail, port }: Props & { port: number }) {
  const aui = useAui();
  const open = useOpenNewThreadDraft();
  const busy = useStartingTask(id);
  const run = useTaskStart(port);
  const start = () =>
    run(
      id,
      async (requestId) => {
        let localId = draftOfRequest(requestId);
        const onPrefill = (draft: string) => {
          localId = draft;
          patchDraftConfig(draft, { taskKey: id, requestId });
        };
        if (!localId) await open({ projectId, prefill: text, onPrefill });
        if (!localId) return;
        const { remoteId } = await aui.threads.item({ id: localId }).initialize();
        return { chatId: remoteId, initialMessage: text };
      },
      started,
    );
  return (
    <Button
      className={
        detail
          ? undefined
          : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 group-hover/row:opacity-100 group-focus-within/row:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100'
      }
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
