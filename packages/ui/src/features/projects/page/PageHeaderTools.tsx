import { Brain } from 'lucide-react';
import { MY_WORK } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { useSharedWork } from '../../cloud/workspace';
import { MemoryEditor } from '../../my-work/MemoryEditor';
import { useActiveIdentity } from '../../sessions/use-active-identity';
import { useDirectBot } from '../bot-directory';
import { useProjectSettings } from '../project-settings-store';
import { PageTabs } from './PageTabs';

function CoordinatorMemory({ projectId, name }: { projectId: string; name: string }) {
  const open = useProjectSettings((s) => s.open);
  const label = `${name} memory and settings`;
  return (
    <Hint label={label}>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={label}
        data-testid="project-coordinator-settings"
        className="shrink-0 text-muted-foreground"
        onClick={() => open(projectId, 'bots')}
      >
        <Brain />
      </Button>
    </Hint>
  );
}

/** The end of the header on Home and on a project's page: the bot's memory, then Overview and Chat. */
export function PageHeaderTools() {
  const { chatId, projectId, noProject } = useActiveIdentity();
  const bot = useDirectBot(chatId);
  const accountId = useSharedWork()?.account.profile.id ?? null;
  const pageId = noProject ? MY_WORK : projectId;
  if (!bot?.coordinator || !pageId) return null;
  return (
    <>
      {pageId === MY_WORK ? (
        <MemoryEditor key={JSON.stringify(accountId)} accountId={accountId} />
      ) : (
        <CoordinatorMemory projectId={pageId} name={bot.name} />
      )}
      <PageTabs pageId={pageId} />
    </>
  );
}
