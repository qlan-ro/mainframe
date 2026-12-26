import { useAui } from '@assistant-ui/react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { unarchiveChat } from '@/lib/api/chats';
import { useDaemonPort } from './runtime/daemon-port-context';

type RestoreState = 'idle' | 'pending' | 'restored' | 'failed';

export function RestoreSession({ chatId }: { chatId: string }) {
  const port = useDaemonPort();
  const aui = useAui();
  const [state, setState] = useState<RestoreState>('idle');
  async function restore() {
    setState('pending');
    try {
      await unarchiveChat(port, chatId);
      setState('restored');
      void aui.threads.reload();
    } catch {
      setState('failed');
    }
  }
  return <RestoreLine state={state} restore={restore} />;
}

export function RestoreLine({ state, restore }: { state: RestoreState; restore: () => void }) {
  return (
    <div className="flex items-center justify-center gap-3 border-t px-3 py-2 text-meta text-muted-foreground">
      <span role="status">
        {state === 'restored'
          ? 'Session restored'
          : state === 'failed'
            ? 'Couldn’t restore this session. Check the worker connection.'
            : 'This session is archived. You can read it, but can’t reply.'}
      </span>
      {state !== 'restored' && (
        <Button
          data-testid="restore-session-btn"
          size="sm"
          variant="outline"
          disabled={state === 'pending'}
          onClick={restore}
        >
          {state === 'pending' ? 'Restoring…' : state === 'failed' ? 'Try again' : 'Restore'}
        </Button>
      )}
    </div>
  );
}
