import { useState } from 'react';
import { Brain, ChevronDown, List, Search } from 'lucide-react';
import type { ProjectBot } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { FadeLabel } from '@/components/ui/fade-label';
import { Hint } from '@/components/ui/hint';
import { Separator } from '@/components/ui/separator';
import { useFindInChatStore } from '@/features/chat/find/find-in-chat-store';
import { usePageSplit } from '@/store/page-split';
import { useNotesOwner } from '../../cloud/account';
import { MemoryDialog } from '../../my-work/MemoryDialog';
import { useProjectSettings } from '../project-settings-store';

/** Slides the Overview over the chat. Away while both stand side by side. */
export function OverviewToggle() {
  const { fits, open, toggle } = usePageSplit();
  if (fits) return null;
  return (
    <Hint label={open ? 'Hide overview' : 'Show overview'}>
      <Button
        variant="ghost"
        data-testid="page-overview-toggle"
        data-overview-toggle
        aria-label="Overview"
        aria-expanded={open}
        aria-controls="page-overview"
        className="h-7 shrink-0 gap-1.5 px-2 text-body font-normal text-muted-foreground hover:bg-sidebar-accent aria-expanded:bg-accent-fill/10 aria-expanded:text-accent-ink"
        onClick={() => {
          const settings = useProjectSettings.getState();
          if (!settings.projectId || !open) toggle();
          settings.close();
        }}
      >
        <List aria-hidden />
        <span className="@max-[30rem]/trailing:hidden">Overview</span>
      </Button>
    </Hint>
  );
}

function BotMark({ name }: { name: string }) {
  return (
    <span
      aria-hidden
      className="flex size-5.5 shrink-0 items-center justify-center rounded-full bg-accent-fill/12 text-xs font-semibold text-accent-ink"
    >
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
}

/** The coordinator of Home or a project: its name, and what belongs to its chat. */
export function CoordinatorMenu({ bot, projectId }: { bot: ProjectBot; projectId?: string }) {
  const accountId = useNotesOwner();
  const showBot = useProjectSettings((s) => s.showBot);
  const find = useFindInChatStore((s) => s.open);
  const [memory, setMemory] = useState(false);
  function showFind() {
    useProjectSettings.getState().close();
    find();
  }
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            data-testid="chat-header-coordinator"
            aria-label={bot.name}
            className="h-7 min-w-0 gap-1.5 px-1.5 text-body font-medium hover:bg-sidebar-accent"
          >
            <BotMark name={bot.name} />
            <FadeLabel className="max-w-40 @max-[26rem]/trailing:hidden">{bot.name}</FadeLabel>
            <ChevronDown aria-hidden className="text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuItem
            data-testid="coordinator-memory"
            onSelect={() => (projectId ? showBot(projectId, `own:${bot.id}`) : setMemory(true))}
          >
            <Brain />
            {projectId ? 'Memory and instructions' : 'Memory'}
          </DropdownMenuItem>
          <DropdownMenuItem data-testid="coordinator-find" onSelect={showFind}>
            <Search />
            Find in chat
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Separator orientation="vertical" className="mx-1 h-4! self-center!" />
      {memory && <MemoryDialog key={JSON.stringify(accountId)} accountId={accountId} close={() => setMemory(false)} />}
    </>
  );
}
