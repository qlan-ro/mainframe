import { useState } from 'react';
import { CircleCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FadeLabel } from '@/components/ui/fade-label';
import { useActiveDaemon } from '../daemon/active-daemon-context';
import { setupName, type WorkerSetup } from './setups';
import { providerNames } from './step-text';
import { tryWorker } from './try-worker';

function audience({ project, target, projectWide }: WorkerSetup) {
  if (!project) return 'Only you can use it, in any project.';
  if (target) return `Only you can use it, in ${project.name}. This setup doesn’t create workspaces for other members.`;
  return projectWide
    ? `Everyone in ${project.name} has access. Each of them can start once their own workspace is running on the server.`
    : `Only you can use it until you allow others on the Workers tab of ${project.name}.`;
}

export function ReadyPage({ setup, close }: { setup: WorkerSetup; close: () => void }) {
  const { switchTo } = useActiveDaemon();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState('');
  async function tryIt() {
    setOpening(true);
    setError('');
    try {
      await tryWorker(setup, switchTo);
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t connect to this worker. Try again.');
      setOpening(false);
    }
  }
  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex min-w-0 items-center gap-2">
          <CircleCheck aria-hidden className="size-5 shrink-0 text-success" />
          <FadeLabel>{setupName(setup)} is ready</FadeLabel>
        </DialogTitle>
        <DialogDescription>
          {audience(setup)}
          {setup.providers.length > 0 &&
            ` ${providerNames(setup.providers)} ${setup.providers.length > 1 ? 'are' : 'is'} ready to use.`}
        </DialogDescription>
      </DialogHeader>
      {error && (
        <p role="alert" className="text-sm text-fail">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" disabled={opening} onClick={close} data-testid="worker-setup-done">
          Done
        </Button>
        <Button type="button" autoFocus disabled={opening} onClick={() => void tryIt()} data-testid="worker-setup-try">
          {opening ? 'Opening…' : 'Try it'}
        </Button>
      </DialogFooter>
    </>
  );
}
