import { useAui } from '@assistant-ui/react';
import { useState } from 'react';
import { Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { StateRow } from '@/features/shared/StateRow';
import { unarchiveChat } from '@/lib/api/chats';
import { useDaemonPort } from './runtime/daemon-port-context';
import { useIsUnsent } from './sidebar/unsent-chats';

type RestoreState = 'idle' | 'pending' | 'restored' | 'failed';

export function RestoreSession({ chatId }: { chatId: string }) {
  const port = useDaemonPort();
  const aui = useAui();
  const [state, setState] = useState<RestoreState>('idle');
  async function restore() {
    if (state === 'idle') setState('pending');
    try {
      await unarchiveChat(port, chatId);
      setState('restored');
      void aui.threads.reload();
    } catch {
      setState('failed');
    }
  }
  return <RestoreLine state={state} restore={restore} unsent={useIsUnsent(chatId)} />;
}

interface RestoreLineProps {
  state: RestoreState;
  restore: () => Promise<void>;
  /** A message was written here and not sent. */
  unsent?: boolean;
}

export function RestoreLine({ state, restore, unsent }: RestoreLineProps) {
  if (state === 'failed')
    return (
      <div className="border-t px-3 py-2">
        <div className="mx-auto max-w-md">
          <StateRow
            state="failed"
            message="Not restored"
            reason="The worker didn’t answer"
            onRetry={restore}
            testId="restore-session-btn"
          />
        </div>
      </div>
    );
  return (
    <div className="flex items-center justify-center gap-3 border-t px-3 py-2 text-meta text-muted-foreground">
      <span role="status" className="flex items-center gap-1.5">
        {state === 'restored' ? (
          <>
            <Check aria-hidden className="size-3.5 text-success" />
            <span className="text-success">Session restored</span>
          </>
        ) : unsent ? (
          'This session is archived. Restore it to send your message.'
        ) : (
          'This session is archived. You can read it, but can’t reply.'
        )}
      </span>
      {state !== 'restored' && (
        <Button data-testid="restore-session-btn" variant="outline" busy={state === 'pending'} onClick={restore}>
          Restore
        </Button>
      )}
    </div>
  );
}
