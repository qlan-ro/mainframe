import { useEffect, useRef } from 'react';
import { Loader2, RotateCw, X } from 'lucide-react';
import { fileName } from '@/features/chat/tools/html-preview/html-path';
import { cn } from '@/lib/utils';
import type { EmbedTab } from './embed-workspace-store';

interface Props {
  tabs: EmbedTab[];
  active: string | null;
  /** The active file is being written: there is nothing to read again yet. */
  writing: boolean;
  onSelect: (path: string) => void;
  onReload: (path: string) => void;
  onClose: (path: string) => void;
}

const ICON_BUTTON = 'grid size-11 shrink-0 place-items-center text-muted-foreground focus-visible:focus-line-inset';

function Tab({
  path,
  selected,
  onSelect,
  onClose,
}: Pick<Props, 'onSelect' | 'onClose'> & { path: string; selected: boolean }) {
  const tab = useRef<HTMLDivElement>(null);
  const title = fileName(path);
  useEffect(() => {
    if (selected) tab.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selected]);
  return (
    <div
      ref={tab}
      className={cn('flex max-w-56 shrink-0 items-center rounded-lg', selected ? 'bg-muted' : 'text-muted-foreground')}
    >
      <button
        type="button"
        aria-current={selected ? 'page' : undefined}
        data-testid={`embed-tab-${path}`}
        className="h-11 min-w-11 truncate pl-3 text-left text-sm focus-visible:focus-line-inset"
        onClick={() => onSelect(path)}
      >
        {title}
      </button>
      <button type="button" aria-label={`Close ${title}`} className={ICON_BUTTON} onClick={() => onClose(path)}>
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}

export function EmbedTabStrip({ tabs, active, writing, onSelect, onReload, onClose }: Props) {
  return (
    <nav aria-label="Open files" className="flex shrink-0 items-center border-b">
      <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto p-1" data-scrollbar="none">
        {tabs.map(({ path }) => (
          <Tab key={path} path={path} selected={path === active} onSelect={onSelect} onClose={onClose} />
        ))}
      </div>
      {writing && (
        <span role="status" aria-label="Writing" className={ICON_BUTTON}>
          <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden />
        </span>
      )}
      {active && !writing && (
        <button
          type="button"
          aria-label={`Reload ${fileName(active)}`}
          className={ICON_BUTTON}
          onClick={() => onReload(active)}
        >
          <RotateCw className="size-4" aria-hidden />
        </button>
      )}
    </nav>
  );
}
