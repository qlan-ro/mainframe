/** Once the agent has stopped: the saved keys that services refused in its last turn, each with a way to replace it. */
import { useEffect, useState } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { KeyRoundIcon } from 'lucide-react';
import type { Credential } from '@qlan-ro/mainframe-types';
import { refusedKey, type RefusedKey } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/credential-row';
import type { ToolPart } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { Button } from '@/components/ui/button';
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
import { credentialsApi } from '@/lib/api/credentials';
import { getHost } from '@/lib/host';
import { cn } from '@/lib/utils';
import { problemText } from './problems';
import { replaceKey, settleRefusal, useRefusedKeys } from './replace-key';

interface Shown {
  role: string;
  content: readonly { type: string }[];
  createdAt?: Date;
}

/** By key: the last call of the turn says whether the service takes it. */
export function refusedIn(messages: readonly Shown[]): RefusedKey[] {
  const start = messages.map(({ role }) => role).lastIndexOf('user');
  const refused = new Map<string, RefusedKey>();
  for (const { content, createdAt } of messages.slice(start + 1))
    for (const part of content) {
      if (part.type !== 'tool-call') continue;
      const tool = part as unknown as ToolPart;
      const found = refusedKey(tool);
      const name = String((tool.args as { credential?: unknown } | undefined)?.credential).toLowerCase();
      if (found) refused.set(name, { ...found, at: found.at ?? createdAt?.getTime() });
      else if (found === null) refused.delete(name);
    }
  return [...refused.values()];
}

export function RefusedKeys({ chatId }: { chatId: string | null }) {
  // A string, so a streamed chunk doesn't render this again.
  const found = useAuiState((s) => (s.thread.isRunning ? '[]' : JSON.stringify(refusedIn(s.thread.messages ?? []))));
  const settled = useRefusedKeys((s) => s.settled);
  if (!chatId || !getHost().credentialApproval) return null;
  const keys = (JSON.parse(found) as RefusedKey[]).filter(({ callId }) => !settled.has(callId));
  if (!keys.length) return null;
  return (
    <div className="mb-2 grid max-h-60 gap-2 overflow-auto p-1">
      {keys.map((key) => (
        <RefusedKeyCard key={key.callId} refused={key} chatId={chatId} />
      ))}
    </div>
  );
}

function useCredentialNamed(name: string): Credential | undefined {
  const [found, setFound] = useState<Credential>();
  // Another session on screen may have replaced the same key.
  const settled = useRefusedKeys((s) => s.settled);
  useEffect(() => {
    let current = true;
    credentialsApi.list().then(
      (all) => {
        const named = (one: Credential) => one.purpose === 'agent' && one.name.toLowerCase() === name.toLowerCase();
        if (current) setFound(all.find(named));
      },
      // An offline worker says so elsewhere, and it can't replace anything.
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [name, settled]);
  return found;
}

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'long', day: 'numeric' });

function RefusedKeyCard({ refused: { callId, name, host, at }, chatId }: { refused: RefusedKey; chatId: string }) {
  const credential = useCredentialNamed(name);
  const worker = workerLabel(useActiveWorkerId());
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const changedSince = !!credential && at !== undefined && Date.parse(credential.updatedAt) > at;
  if (!credential || changedSince) return null;
  async function replace(known: Credential) {
    setBusy(true);
    setProblem(null);
    await replaceKey(callId, chatId, known).catch((error: unknown) => setProblem(problemText(error, worker)));
    setBusy(false);
  }
  return (
    <GateCardShell accent="warning" role="region" aria-label="Key refused">
      <GateHead
        icon={<KeyRoundIcon className="size-3.5" />}
        tileClassName="bg-warning-dot/15 text-warning"
        eyebrow="Key refused"
        title={`Replace “${credential.name}”`}
      />
      <div className={cn(GATE_BODY_INSET, 'grid gap-0.5 pr-4 pb-2 text-body')}>
        <p className="wrap-anywhere text-foreground">{host} no longer accepts this key.</p>
        <p className="text-meta text-muted-foreground">
          Last changed on {day(credential.updatedAt)}. Whoever can use it now still can.
        </p>
        {problem && (
          <p role="alert" className="text-fail">
            {problem}
          </p>
        )}
      </div>
      <GateActions>
        <Button
          className={cn(GATE_BUTTON, GATE_PRIMARY)}
          data-testid="refused-key-replace"
          busy={busy}
          onClick={() => void replace(credential)}
        >
          Replace key…
        </Button>
        <Button
          variant="outline"
          className={cn(GATE_BUTTON, GATE_OUTLINE)}
          data-testid="refused-key-later"
          onClick={() => settleRefusal(callId)}
        >
          Not now
        </Button>
      </GateActions>
    </GateCardShell>
  );
}
