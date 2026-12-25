import { ChevronDown } from 'lucide-react';
import { UnsavedDot } from './UnsavedDot';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ConversationTabDot, useConversationTitle } from '@/features/workspace-chat/conversation-tab-state';
import { useLayoutStore } from '@/store/layout';
import { isConversationTab, type RunTab } from '@/store/run-pane';
import type { LaunchProcessStatus } from '@qlan-ro/mainframe-types';

function ChatName({ tab }: { tab: RunTab }) {
  return <>{useConversationTitle(tab)}</>;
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
          {tabs.some(failed) && <span className="text-fail">Failed</span>}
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
            <span className="min-w-0 break-words">{isConversationTab(tab) ? <ChatName tab={tab} /> : tab.title}</span>
            {(tab.kind === 'code' || tab.kind === 'skill') && tab.path && <UnsavedDot tab={tab} path={tab.path} />}
            {tab.path?.includes('/') && (
              <span className="ml-auto max-w-1/2 break-words text-xs font-normal text-muted-foreground">
                {tab.path.slice(0, tab.path.lastIndexOf('/'))}
              </span>
            )}
            {failed(tab) && <span className="ml-auto text-fail">Failed</span>}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
