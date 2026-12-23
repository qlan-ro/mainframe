/** The title bar's ⋯ menu (D61): only the views that nothing else on screen opens. */
import { Ellipsis, ScanSearch } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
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
        <TitleBarButton testId="title-bar-more" data-tut="automations" label="More">
          <Ellipsis className="size-4" />
        </TitleBarButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center" className="w-52" data-testid="title-bar-more-menu">
        <DropdownMenuItem data-testid="title-bar-more-automations" onSelect={() => setView('automations')}>
          <BoltIcon />
          Automations
          {waiting > 0 && <span className="ml-auto text-xs text-warning tabular-nums">{waiting} waiting</span>}
        </DropdownMenuItem>
        <DropdownMenuItem data-testid="title-bar-more-advisor" onSelect={() => setView('advisor')}>
          <ScanSearch />
          Setup Advisor
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
