import type { ContinueMessage } from '@qlan-ro/mainframe-client-core/transcript/markers/continue-message';
import { Clock, RotateCw } from 'lucide-react';
import { formatClock } from '@/lib/format-clock';
import { Checkpoint } from '../Checkpoint';

const AFTER = { limit: 'after the limit', restart: 'after a restart', 'sign-in': 'after you signed in' };

/** Where a chat went on after a limit, a restart or a sign-in. After a restart, also what the agent was told. */
export function ContinuedOpener({ message }: { message: ContinueMessage }) {
  if (message.after === 'switch') return null;
  const restart = message.after === 'restart';
  const Icon = message.after === 'limit' ? Clock : RotateCw;
  return (
    <div data-testid="chat-continued" className="flex flex-col gap-3">
      <Checkpoint
        className="mf-tr-divider select-none"
        iconClassName="size-3"
        icon={<Icon aria-hidden className="size-3" />}
      >
        {message.byItself ? 'Continued by itself' : 'Continued'} at {formatClock(message.at)}, {AFTER[message.after]}
      </Checkpoint>
      {restart && (
        <div className="rounded-lg border border-border px-3.5 py-2.5">
          <p className="text-meta text-muted-foreground">Told the agent</p>
          <p className="text-transcript text-foreground">{message.told}</p>
        </div>
      )}
    </div>
  );
}
