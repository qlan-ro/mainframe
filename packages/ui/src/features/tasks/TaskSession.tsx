import { Play } from 'lucide-react';
import { useStartingTask, useTaskStart } from './use-task-start';
import { useCreateTaskSession } from './use-create-task-session';
import type { TaskKey } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { useKnownDaemonPort } from '../sessions/runtime/daemon-port-context';
import { SessionLink, TaskSessionList } from './SessionLink';
import { useTaskSessions } from './task-sessions';

interface Props {
  id: TaskKey;
  projectId: string;
  text: string;
  /** On the task's own page: a full button, and below it every session of the task. */
  detail?: boolean;
  allowStart?: boolean;
  /** On the board: says since when the session is as it is. */
  timed?: boolean;
  close?: () => void;
}

export function TaskSession(props: Props) {
  const ids = useTaskSessions(props.id);
  const port = useKnownDaemonPort();
  if (port === null) return null;
  const start = props.allowStart !== false && <StartDraft {...props} port={port} />;
  if (!props.detail) return ids?.[0] ? <SessionLink id={ids[0]} timed={props.timed} /> : start;
  return (
    <>
      {start && <div className="flex justify-end">{start}</div>}
      <TaskSessionList ids={ids} shared close={props.close} />
    </>
  );
}

function StartDraft({ id, projectId, text, close, detail, port }: Props & { port: number }) {
  const create = useCreateTaskSession(port);
  const busy = useStartingTask(id);
  const run = useTaskStart(port);
  const start = () =>
    run(id, async (requestId, current) => ({
      chatId: await create(id, projectId, requestId, current),
      initialMessage: text,
    })).then((opened) => {
      if (opened) close?.();
    });
  return (
    <Button
      className={
        detail
          ? undefined
          : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 group-hover/row:opacity-100 group-focus-within/row:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100'
      }
      busy={busy}
      size={detail ? 'default' : 'xs'}
      variant={detail ? 'secondary' : 'ghost'}
      aria-label={detail ? undefined : 'Start session'}
      data-testid={`task-start-${id}`}
      onClick={(e) => {
        e.stopPropagation();
        void start();
      }}
    >
      <Play />
      {detail ? 'Start session' : 'Start'}
    </Button>
  );
}
