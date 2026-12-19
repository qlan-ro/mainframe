import { LockIcon } from 'lucide-react';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

interface Props {
  /** Shared work is offered only with project access. */
  tabs: boolean;
  mode: 'browse' | 'capture' | 'shared';
  onTab: (kind: 'browse' | 'shared') => void;
}

export function LibraryTitle({ tabs, mode, onTab }: Props) {
  if (!tabs)
    return (
      <div className="flex min-w-0 items-center gap-2">
        <LockIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <h2 className="truncate text-title font-semibold text-foreground">Private artifact library</h2>
      </div>
    );
  return (
    <Tabs
      value={mode === 'shared' ? 'shared' : 'browse'}
      onValueChange={(v) => onTab(v === 'shared' ? 'shared' : 'browse')}
    >
      <TabsList aria-label="Artifact library">
        <TabsTrigger className="flex-none" value="browse">
          <LockIcon />
          Private drafts
        </TabsTrigger>
        <TabsTrigger className="flex-none" value="shared" data-testid="library-shared">
          Shared
        </TabsTrigger>
      </TabsList>
    </Tabs>
  );
}
