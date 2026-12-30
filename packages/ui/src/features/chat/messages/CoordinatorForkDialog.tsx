import { useRef, useState, type ReactElement } from 'react';
import { useAui } from '@assistant-ui/react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { forkChat } from '@/lib/api/chats';
import { renameAcpSession } from '@/lib/daemon/acp-sessions';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { openSessionById } from '@/lib/session-nav';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { refreshChats } from '@/features/sessions/ws/refresh-chats';
import { recordCoordinatorFork } from './coordinator-fork-index';

type ForkSource = {
  workerId: string;
  chatId: string;
  replyId: string;
  fromMessageId?: string;
};

function useNamedFork({ workerId, chatId, replyId, fromMessageId }: ForkSource) {
  const port = useDaemonPort();
  const { threads } = useAui();
  const child = useRef<Awaited<ReturnType<typeof forkChat>>>(undefined);
  const busy = useRef(false);

  async function create(title: string) {
    if (busy.current) return;
    busy.current = true;
    try {
      if (getActiveDaemon().id !== workerId) return;
      if (!child.current) {
        child.current = await forkChat(port, chatId, fromMessageId ? { fromMessageId } : undefined);
        recordCoordinatorFork(workerId, chatId, replyId, child.current.id);
      }
      if (getActiveDaemon().id !== workerId) return;
      await renameAcpSession(port, child.current.id, title, child.current.adapterId);
      if (getActiveDaemon().id !== workerId) return;
      const { mainThreadId, threadItems } = threads.getState();
      if (threadItems.some((item) => item.id === mainThreadId && item.remoteId === chatId)) {
        openSessionById(child.current.id);
      }
    } finally {
      busy.current = false;
      if (child.current && getActiveDaemon().id === workerId) void refreshChats(threads, [child.current.id]);
    }
  }

  return { create, created: () => child.current !== undefined };
}

export function CoordinatorForkDialog({ trigger, ...source }: ForkSource & { trigger: ReactElement }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open}>
      <DialogTrigger asChild onClick={() => setOpen(true)}>
        {trigger}
      </DialogTrigger>
      {open && <ForkForm source={source} close={() => setOpen(false)} />}
    </Dialog>
  );
}

function useForkForm(source: ForkSource, close: () => void) {
  const { create, created } = useNamedFork(source);
  const [name, setName] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  async function submit() {
    if (working || !name.trim()) return;
    setWorking(true);
    setError('');
    try {
      await create(name.trim());
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Try again.');
      setWorking(false);
    }
  }
  return { name, setName, working, error, submit, created: created() };
}

function ForkForm({ source, close }: { source: ForkSource; close: () => void }) {
  const { name, setName, working, error, submit, created } = useForkForm(source, close);
  return (
    <DialogContent
      showCloseButton={false}
      onEscapeKeyDown={(event) => {
        event.preventDefault();
        if (!working) close();
      }}
      onPointerDownOutside={(event) => event.preventDefault()}
    >
      <DialogHeader>
        <DialogTitle>Fork from here</DialogTitle>
        <DialogDescription>Start a new session from this reply.</DialogDescription>
      </DialogHeader>
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <Label className="grid gap-2">
          Session name
          <Input
            autoFocus
            data-testid="chat-coordinator-fork-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            disabled={working}
            error={
              error &&
              `${created ? 'The fork was created, but its name wasn’t saved.' : 'Couldn’t create the fork.'} ${error}`
            }
          />
        </Label>
        <DialogFooter>
          <Button
            data-testid="chat-coordinator-fork-cancel"
            variant="outline"
            type="button"
            onClick={close}
            disabled={working}
          >
            {created ? 'Close' : 'Cancel'}
          </Button>
          <Button
            data-testid="chat-coordinator-fork-submit"
            type="submit"
            busy={working}
            disabledReason={name.trim() ? undefined : 'Type a name first'}
          >
            {error ? 'Try again' : created ? 'Save name' : 'Create fork'}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
