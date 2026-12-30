/** A program of this session needs a key: one field, whose text goes into `.env.local` and is never shown again. */
import { useEffect, useId, useState } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { KeyRoundIcon } from 'lucide-react';
import type { EnvKeyRequest } from '@qlan-ro/mainframe-types';
import { ENV_KEY_TOOL } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/credential-row';
import { Button } from '@/components/ui/button';
import { FieldMessage } from '@/components/ui/field-feedback';
import { Input } from '@/components/ui/input';
import {
  GATE_BODY_INSET,
  GATE_BUTTON,
  GATE_OUTLINE,
  GATE_PRIMARY,
  GateActions,
  GateCardShell,
  GateHead,
} from '@/features/chat/gates/shared/GateShell';
import { useSessionItems } from '@/features/chat/orchestration/use-session-items';
import { useActiveWorkerId, workerLabel } from '@/features/projects/placement/worker-client';
import { waitingTasks, type WaitingTask } from '@/features/sessions/view-model/agent-provenance';
import type { SessionCustom } from '@/features/sessions/view-model/chat-to-thread-custom';
import { credentialsApi } from '@/lib/api/credentials';
import { workerInSentence } from '@/lib/daemon/local-target';
import { mfToast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { problemCode, problemText } from './problems';

/** The keys `chatId` waits for, asked for again whenever `again` changes. The cards stay meanwhile, with what is typed in them. */
function useWaitingKeys(chatId: string | null, again: string | number) {
  const [waiting, setWaiting] = useState<EnvKeyRequest[]>([]);
  useEffect(() => setWaiting([]), [chatId]);
  useEffect(() => {
    if (!chatId) return;
    let current = true;
    credentialsApi.envKeys(chatId).then(
      (keys) => current && setWaiting(keys),
      // An offline worker says so elsewhere.
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [chatId, again]);
  return { waiting, answered: (id: string) => setWaiting((keys) => keys.filter((key) => key.id !== id)) };
}

/**
 * Asks the worker again whenever a turn starts or ends, or the session's status changes: an answer from the
 * phone, or a message instead of one, does that.
 */
function useEnvKeys(chatId: string | null) {
  const running = useAuiState((s) => s.thread.isRunning);
  const status = useAuiState((s) => (s.threadListItem?.custom as SessionCustom | undefined)?.displayStatus);
  const calls = useAuiState(
    (s) =>
      (s.thread.messages ?? []).filter(({ content }) =>
        content?.some((part) => part.type === 'tool-call' && part.toolName === ENV_KEY_TOOL),
      ).length,
  );
  return useWaitingKeys(calls ? chatId : null, `${calls} ${running} ${status}`);
}

export function EnvKeyCards({ chatId }: { chatId: string | null }) {
  return <Cards {...useEnvKeys(chatId)} />;
}

/** What the tasks and bots of this chat need: their own chats may never be opened. */
export function TaskEnvKeyCards({ chatId }: { chatId: string | null }) {
  const items = useSessionItems();
  if (!chatId) return null;
  return waitingTasks(items, chatId).map((task) => <TaskCards key={task.chatId} {...task} />);
}

function TaskCards({ chatId, row }: WaitingTask) {
  return <Cards {...useWaitingKeys(chatId, row.updatedAt)} from={row.title} />;
}

function Cards({ waiting, answered, from }: ReturnType<typeof useWaitingKeys> & { from?: string }) {
  if (!waiting.length) return null;
  return (
    <div className="mb-2 grid max-h-72 gap-2 overflow-auto p-1">
      {waiting.map((request) => (
        <EnvKeyCard key={request.id} request={request} from={from} onAnswered={() => answered(request.id)} />
      ))}
    </div>
  );
}

function useAnswer(id: string, onAnswered: () => void) {
  const worker = workerLabel(useActiveWorkerId());
  const [busy, setBusy] = useState<'fill' | 'skip' | null>(null);
  const [problem, setProblem] = useState<string>();
  async function answer(kind: 'fill' | 'skip', request: () => Promise<void>) {
    if (busy) return;
    setBusy(kind);
    setProblem(undefined);
    try {
      await request();
      onAnswered();
    } catch (error) {
      // The request is over; only its agent didn’t hear of it.
      if (problemCode(error) === 'agent_not_told') {
        mfToast.error(problemText(error, worker));
        onAnswered();
      } else setProblem(problemText(error, worker));
    }
    setBusy(null);
  }
  return {
    busy,
    problem,
    worker,
    fill: (value: string) => answer('fill', () => credentialsApi.fillEnvKey(id, value)),
    skip: () => answer('skip', () => credentialsApi.skipEnvKey(id)),
  };
}

function EnvKeyCard(props: { request: EnvKeyRequest; from?: string; onAnswered: () => void }) {
  const { request, from, onAnswered } = props;
  const { id, name, git } = request;
  const field = useId();
  const [value, setValue] = useState('');
  const { busy, problem, worker, fill, skip } = useAnswer(id, onAnswered);
  return (
    <GateCardShell accent="warning" role="region" aria-label="Key needed">
      <GateHead
        icon={<KeyRoundIcon className="size-3.5" />}
        tileClassName="bg-warning-dot/15 text-warning"
        eyebrow="Key needed"
        title={`Fill in ${name}`}
        subtitle={from && `For ${from}`}
      />
      <form
        id={`${field}-form`}
        className={cn(GATE_BODY_INSET, 'grid gap-2 pr-4 pb-2')}
        onSubmit={(event) => {
          event.preventDefault();
          if (value.trim()) void fill(value);
        }}
      >
        <Input
          type="password"
          value={value}
          autoComplete="off"
          spellCheck={false}
          aria-label={name}
          aria-invalid={!!problem}
          aria-describedby={field}
          data-testid="env-key-value"
          onChange={(event) => setValue(event.target.value)}
        />
        <p id={field} className="text-meta text-muted-foreground">
          Goes into <code className="font-mono">.env.local</code>
          {git && ', which Git ignores'}. It isn’t shown in the chat, but programs and agents on{' '}
          {workerInSentence(worker)} can open that file.
        </p>
        <FieldMessage error={problem} />
      </form>
      <GateActions>
        <Button
          type="submit"
          form={`${field}-form`}
          className={cn(GATE_BUTTON, GATE_PRIMARY)}
          busy={busy === 'fill'}
          disabledReason={value.trim() ? undefined : 'Enter the key first'}
          data-testid="env-key-save"
        >
          Save and go on
        </Button>
        <Button
          variant="outline"
          className={cn(GATE_BUTTON, GATE_OUTLINE)}
          busy={busy === 'skip'}
          data-testid="env-key-skip"
          onClick={() => void skip()}
        >
          Go on without it
        </Button>
      </GateActions>
    </GateCardShell>
  );
}
