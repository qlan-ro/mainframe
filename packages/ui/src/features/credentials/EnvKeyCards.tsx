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
import { useActiveWorkerId, workerLabel } from '@/features/projects/placement/worker-client';
import type { SessionCustom } from '@/features/sessions/view-model/chat-to-thread-custom';
import { credentialsApi } from '@/lib/api/credentials';
import { workerInSentence } from '@/lib/daemon/local-target';
import { mfToast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { problemCode, problemText } from './problems';

/**
 * Asks the worker again whenever a turn starts or ends, or the session's status changes: an answer from the
 * phone, or a message instead of one, does that. The cards stay meanwhile, with what is typed in them.
 */
function useEnvKeys(chatId: string | null) {
  const [waiting, setWaiting] = useState<EnvKeyRequest[]>([]);
  const running = useAuiState((s) => s.thread.isRunning);
  const status = useAuiState((s) => (s.threadListItem?.custom as SessionCustom | undefined)?.displayStatus);
  const calls = useAuiState(
    (s) =>
      (s.thread.messages ?? []).filter(({ content }) =>
        content?.some((part) => part.type === 'tool-call' && part.toolName === ENV_KEY_TOOL),
      ).length,
  );
  const asked = calls > 0;
  useEffect(() => setWaiting([]), [chatId, asked]);
  useEffect(() => {
    if (!chatId || !calls) return;
    let current = true;
    credentialsApi.envKeys(chatId).then(
      (keys) => current && setWaiting(keys),
      // An offline worker says so elsewhere.
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [chatId, calls, running, status]);
  return { waiting, answered: (id: string) => setWaiting((keys) => keys.filter((key) => key.id !== id)) };
}

export function EnvKeyCards({ chatId }: { chatId: string | null }) {
  const { waiting, answered } = useEnvKeys(chatId);
  if (!waiting.length) return null;
  return (
    <div className="mb-2 grid max-h-72 gap-2 overflow-auto p-1">
      {waiting.map((request) => (
        <EnvKeyCard key={request.id} request={request} onAnswered={() => answered(request.id)} />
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

function EnvKeyCard({ request, onAnswered }: { request: EnvKeyRequest; onAnswered: () => void }) {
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
