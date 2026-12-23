import { LayoutList, MessageCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { ViewTab } from '@/store/view-tabs';
import { useProjectSettings } from '../project-settings-store';
import { usePageTab } from './use-page-tab';

/** Overview or Chat. Where the header has no room for both names, one button shows the other tab. */
export function PageTabs({ pageId }: { pageId: string }) {
  const { tab = 'overview', choose } = usePageTab(pageId);
  const covered = useProjectSettings((s) => s.projectId === pageId);
  const other: ViewTab = tab === 'chat' ? 'overview' : 'chat';
  const Icon = other === 'chat' ? MessageCircle : LayoutList;
  return (
    <>
      <Tabs
        // Project settings covers the page, so neither tab is the one on screen.
        value={covered ? '' : tab}
        onValueChange={(next) => choose(next as ViewTab)}
        activationMode="manual"
        className="mr-1 ml-1 shrink-0 @max-[26rem]/trailing:hidden"
      >
        <TabsList aria-label="View" className="gap-px rounded-md p-0.5 group-data-horizontal/tabs:h-7">
          <TabsTrigger value="overview" data-testid="page-tab-overview" className="flex-none px-2.5">
            Overview
          </TabsTrigger>
          <TabsTrigger value="chat" data-testid="page-tab-chat" className="flex-none px-2.5">
            Chat
          </TabsTrigger>
        </TabsList>
      </Tabs>
      <Hint label={`Show ${other}`}>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Show ${other}`}
          data-testid="page-tab-other"
          className="hidden shrink-0 text-muted-foreground @max-[26rem]/trailing:inline-flex"
          onClick={() => choose(other)}
        >
          <Icon />
        </Button>
      </Hint>
    </>
  );
}
