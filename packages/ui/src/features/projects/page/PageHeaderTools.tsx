import { List } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { usePageSplit } from '@/store/page-split';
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
