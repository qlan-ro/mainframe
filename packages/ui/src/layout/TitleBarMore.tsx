import { toggleCheatSheet } from '@/features/shortcuts/cheat-sheet-store';
import { chordHint } from '@/features/shortcuts/chord-hint';
import { Keyboard, Ellipsis, ScanSearch } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { BoltIcon } from '@/components/ui/glyphs';
import { selectPendingInteractionCount, useAutomationsStore } from '@/features/automations/data/use-automations-store';
import { useUiPrefs } from '@/store/ui-prefs';
import { TitleBarButton } from './TitleBarButton';

export function TitleBarMore() {
  const setView = useUiPrefs((s) => s.setSidebarView);
  const waiting = useAutomationsStore(selectPendingInteractionCount);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <TitleBarButton
          testId="title-bar-more"
          data-tut="automations"
          label="Automations, Setup Advisor and keyboard shortcuts"
        >
          <Ellipsis className="size-4" />
        </TitleBarButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center" className="w-72" data-testid="title-bar-more-menu">
        <DropdownMenuItem data-testid="title-bar-more-automations" onSelect={() => setView('automations')}>
          <BoltIcon />
          <span>
            Automations<span className="block text-meta text-muted-foreground">Agent runs that start on their own</span>
          </span>
          {waiting > 0 && <span className="ml-auto text-xs text-warning tabular-nums">{waiting} waiting</span>}
        </DropdownMenuItem>
        <DropdownMenuItem data-testid="title-bar-more-advisor" onSelect={() => setView('advisor')}>
          <ScanSearch />
          <span>
            Setup Advisor
            <span className="block text-meta text-muted-foreground">Suggests skills and plugins for a project</span>
          </span>
        </DropdownMenuItem>
        <DropdownMenuItem data-testid="title-bar-more-shortcuts" onSelect={toggleCheatSheet}>
          <Keyboard />
          <span>
            Keyboard shortcuts
            <span className="block text-meta text-muted-foreground">See the keys for each action</span>
          </span>
          <DropdownMenuShortcut className="bg-transparent">{chordHint('app.cheat-sheet')}</DropdownMenuShortcut>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
