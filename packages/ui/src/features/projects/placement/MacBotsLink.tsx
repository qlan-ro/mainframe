import { Button } from '@/components/ui/button';
import { SettingRow } from '../../settings/panes/shared/SettingRow';
import { linkMacProject, useMacProject } from './mac-bots';
import { LOCAL_WORKER, type Origin } from './placement-store';

/** On a Home elsewhere: which This Mac project's private bots it may ask. Only a person links them. */
export function MacBotsLink({ origin, projectName }: { origin: Origin; projectName: string }) {
  const linked = useMacProject(origin) != null;
  if (origin.workerId === LOCAL_WORKER) return null;
  return (
    <SettingRow
      title="Bots on This Mac"
      testId="placement-mac-link"
      description={
        linked
          ? 'Your private bots in a project on This Mac are listed above.'
          : 'Link a project on This Mac to use its private bots from here.'
      }
    >
      <Button
        variant="outline"
        size="xs"
        data-testid="placement-mac-link-choose"
        onClick={() => void linkMacProject(origin, projectName)}
      >
        {linked ? 'Change project…' : 'Link a project…'}
      </Button>
    </SettingRow>
  );
}
