import { useState } from 'react';
import { MenuSearchField, MenuSearchInput } from '@/components/ui/menu-search';
import { ChevronDown } from 'lucide-react';
import { useTabUnsaved } from './use-tab-unsaved';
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
import {
  ConversationTabWord,
  useConversationTitle,
  useWaitingConversations,
} from '@/features/workspace-chat/conversation-tab-state';
import { useLayoutStore } from '@/store/layout';
import { isConversationTab, type RunTab } from '@/store/run-pane';
import type { LaunchProcessStatus } from '@qlan-ro/mainframe-types';

interface RowProps {
  tab: RunTab;
  paneId: string;
  failed: boolean;
  query: string;
}
function ChatRow(props: RowProps) {
  const title = useConversationTitle(props.tab);
  return <TabRow {...props} title={title} />;
}
function TabRow({ tab, paneId, failed, query, title }: RowProps & { title?: string }) {
  const activate = useLayoutStore((s) => s.activateRunTab);
  const artifact = useArtifactLabels((labels) => tab.artifact && labels.get(tab.artifact));
  const unsaved = useTabUnsaved(tab);
  title = title ?? artifact?.title ?? tab.title;
  if (![title, tab.path].some((value) => value?.toLowerCase().includes(query))) return null;
  return (
    <DropdownMenuItem key={tab.id} data-testid={`workspace-more-${tab.id}`} onSelect={() => activate(paneId, tab.id)}>
      <FadeLabel>{title}</FadeLabel>
      <span className="ml-auto flex max-w-1/2 min-w-0 shrink-0 items-center gap-2">
        {unsaved && <span className="text-meta text-foreground">unsaved</span>}
        {tab.path?.includes('/') && (
          <FadeLabel className="text-xs font-normal text-muted-foreground">
            {tab.path.slice(0, tab.path.lastIndexOf('/'))}
          </FadeLabel>
        )}
        <ConversationTabWord tab={tab} />
        {failed && <StateWord state="failed" />}
      </span>
    </DropdownMenuItem>
  );
}

function TabSearch({ change }: { change: (value: string) => void }) {
  return (
    <MenuSearchField className="mx-1 my-1 w-auto">
      <MenuSearchInput
        autoFocus
        data-testid="workspace-more-search"
        aria-label="Search tabs"
        placeholder="Search tabs…"
        onChange={(event) => change(event.target.value.trim().toLowerCase())}
        onKeyDown={(event) => {
          if (event.key === 'Escape' || event.key === 'Tab') return;
          event.stopPropagation();
          if (event.nativeEvent.isComposing) return;
          const first = event.currentTarget.closest('[role=menu]')?.querySelector<HTMLElement>('[role=menuitem]');
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            first?.focus();
          }
          if (event.key === 'Enter' && event.currentTarget.value.trim()) {
            event.preventDefault();
            first?.click();
          }
        }}
      />
    </MenuSearchField>
  );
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
  const [query, setQuery] = useState('');
  const long = tabs.length > 8;
  const waiting = useWaitingConversations(tabs);
  if (!tabs.length) return null;
  const failed = (tab: RunTab) => tab.config && statuses[tab.config] === 'failed';
  const failures = tabs.filter(failed).length;
  return (
    <DropdownMenu onOpenChange={() => setQuery('')}>
      <DropdownMenuTrigger asChild>
        <Button data-no-drag data-testid="workspace-more" variant="ghost" size="xs" className="shrink-0">
          <span>
            {tabs.length}
            <span className="@max-[23rem]/trailing:sr-only"> more</span>
          </span>
          {waiting > 0 && (
            <span>
              · <span className="text-warning">{`${waiting} ${waiting === 1 ? 'needs' : 'need'} you`}</span>
            </span>
          )}
          {failures > 0 && (
            <span>
              · <span className="text-fail">{failures} failed</span>
            </span>
          )}
          <ChevronDown aria-hidden className="size-3" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 max-w-[calc(100vw-16px)]">
        {long && <TabSearch change={setQuery} />}
        <div>
          {tabs.map((tab) => {
            const Row = isConversationTab(tab) ? ChatRow : TabRow;
            return <Row key={tab.id} tab={tab} paneId={paneId} failed={!!failed(tab)} query={long ? query : ''} />;
          })}
          <p className="px-2 py-1 text-meta text-muted-foreground hidden only:block">No matching tabs</p>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
