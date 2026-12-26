import type { ReactNode } from 'react';
import { Ellipsis } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { useNativeFileAction } from './viewer-file-path';

interface ViewerShellProps {
  path: string;
  status: string;
  statusRight?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  onFilter?: () => void;
}

function FileMenu({ path, onFilter }: Pick<ViewerShellProps, 'path' | 'onFilter'>) {
  const reveal = useNativeFileAction(path, 'reveal');
  const open = useNativeFileAction(path, 'open');
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-xs" data-testid="viewer-menu" aria-label="File actions">
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {onFilter && (
          <DropdownMenuItem data-testid="viewer-filter" onSelect={onFilter}>
            Filter rows…
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          data-testid="viewer-shell-reveal"
          onSelect={() => emitSurfaceIntent({ type: 'reveal-file', resolved: true, path })}
        >
          Reveal in Files
        </DropdownMenuItem>
        <DropdownMenuItem
          data-testid="viewer-shell-reveal-finder"
          disabled={!!reveal.disabledReason}
          title={reveal.disabledReason ?? undefined}
          onSelect={() => void reveal.run()}
        >
          Reveal in Finder
        </DropdownMenuItem>
        <DropdownMenuItem
          data-testid="viewer-shell-open"
          disabled={!!open.disabledReason}
          title={open.disabledReason ?? undefined}
          onSelect={() => void open.run()}
        >
          Open externally
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function ViewerShell({ path, status, statusRight, actions, children, onFilter }: ViewerShellProps) {
  return (
    <div data-testid="viewer-shell" className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex min-h-8 shrink-0 items-center gap-2 border-b border-border pr-1.5 pl-3 text-xs">
        <span title={path} className="max-w-[45%] truncate font-medium">
          {path.split('/').pop()}
        </span>
        <div className="min-w-0 flex-1 truncate text-muted-foreground">
          <span data-testid="viewer-shell-status">{status}</span>
          {statusRight && <span className="ml-2">{statusRight}</span>}
        </div>
        {actions}
        <FileMenu path={path} onFilter={onFilter} />
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{children}</div>
    </div>
  );
}
