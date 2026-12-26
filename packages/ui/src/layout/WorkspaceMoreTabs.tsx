import { ChevronDown } from 'lucide-react';
import { UnsavedDot } from './UnsavedDot';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { StateWord } from '@/features/shared/StateWord';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useArtifactLabels } from '@/features/artifact-library/tab-context';
import { ConversationTabDot, useConversationTitle } from '@/features/workspace-chat/conversation-tab-state';
import { useLayoutStore } from '@/store/layout';
import { isConversationTab, type RunTab } from '@/store/run-pane';
import type { LaunchProcessStatus } from '@qlan-ro/mainframe-types';

function ChatName({ tab }: { tab: RunTab }) {
  return <>{useConversationTitle(tab)}</>;
}

function TabName({ tab }: { tab: RunTab }) {
  const label = useArtifactLabels((labels) => tab.artifact && labels.get(tab.artifact));
  return isConversationTab(tab) ? <ChatName tab={tab} /> : <>{label?.title ?? tab.title}</>;
}

export function WorkspaceMoreTabs({
  tabs,
  paneId,
  statuses,
}: {
  tabs: RunTab[];
  paneId: string;
  statuses: Record<string, LaunchProcessStatus>;
}) {
  const activate = useLayoutStore((s) => s.activateRunTab);
  if (!tabs.length) return null;
  const failed = (tab: RunTab) => tab.config && statuses[tab.config] === 'failed';
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button data-no-drag data-testid="workspace-more" variant="ghost" size="xs" className="shrink-0">
          {tabs.length} more
          {tabs.some(failed) && <StateWord state="failed" />}
          <span className="hidden text-warning has-[[data-state=waiting]]:inline">
            <span hidden>
              {tabs
                .filter((t) => t.kind === 'chat')
                .map((tab) => (
                  <ConversationTabDot key={tab.id} tab={tab} />
                ))}
            </span>
            Needs you
          </span>
          <ChevronDown aria-hidden className="size-3" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 max-w-[calc(100vw-16px)]">
        {tabs.map((tab) => (
          <DropdownMenuItem
            key={tab.id}
            data-testid={`workspace-more-${tab.id}`}
            onSelect={() => activate(paneId, tab.id)}
          >
            <FadeLabel>
              <TabName tab={tab} />
            </FadeLabel>
            {(tab.kind === 'code' || tab.kind === 'skill') && tab.path && <UnsavedDot tab={tab} />}
            {tab.path?.includes('/') && (
              <FadeLabel className="ml-auto max-w-1/2 text-xs font-normal text-muted-foreground">
                {tab.path.slice(0, tab.path.lastIndexOf('/'))}
              </FadeLabel>
            )}
            {failed(tab) && (
              <span className="ml-auto">
                <StateWord state="failed" />
              </span>
            )}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
