import { Button } from '@/components/ui/button';
import { linkMacProject, useMacProject } from './mac-bots';
import { LOCAL_WORKER, type Origin } from './placement-store';

/** On a Home elsewhere: which This Mac project's private bots it may ask. Only a person links them. */
export function MacBotsLink({ origin, projectName }: { origin: Origin; projectName: string }) {
  const linked = useMacProject(origin) != null;
  if (origin.workerId === LOCAL_WORKER) return null;
  return (
    <div data-testid="placement-mac-link" className="flex items-center justify-between gap-3">
      <span className="min-w-0 text-meta text-muted-foreground">
        {linked
          ? 'Home here can ask your private bots on This Mac.'
          : 'Link a project on This Mac to ask its private bots from Home here.'}
      </span>
      <Button
        variant="ghost"
        size="xs"
        className="shrink-0"
        data-testid="placement-mac-link-choose"
        onClick={() => void linkMacProject(origin, projectName)}
      >
        {linked ? 'Change project' : 'Link This Mac'}
      </Button>
    </div>
  );
}
