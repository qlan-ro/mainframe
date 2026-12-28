import { FadeLabel } from '@/components/ui/fade-label';
import type { ReactNode } from 'react';
import { ChevronRight, Ellipsis, Folder } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { writeToClipboard } from '@/lib/editor/copy-reference';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { useNativeFileAction, useViewerAbsolutePath } from './viewer-file-path';

interface ViewerShellProps {
  path: string;
  status: string;
  actions?: ReactNode;
  children: ReactNode;
}

function FileMenu({ path }: Pick<ViewerShellProps, 'path'>) {
  const reveal = useNativeFileAction(path, 'reveal');
  const open = useNativeFileAction(path, 'open');
  const absolute = useViewerAbsolutePath(path);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-xs" data-testid="viewer-menu" aria-label="File actions">
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        <DropdownMenuItem
          data-testid="viewer-shell-open"
          disabledReason={open.disabledReason ?? undefined}
          onSelect={() => void open.run()}
        >
          Open externally
        </DropdownMenuItem>
        <DropdownMenuItem
          data-testid="viewer-shell-reveal-finder"
          disabledReason={reveal.disabledReason ?? undefined}
          onSelect={() => void reveal.run()}
        >
          Reveal in Finder
        </DropdownMenuItem>
        <DropdownMenuItem
          data-testid="viewer-shell-reveal"
          onSelect={() => emitSurfaceIntent({ type: 'reveal-file', resolved: true, path })}
        >
          Reveal in file tree
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem data-testid="viewer-shell-copy-path" onSelect={() => void writeToClipboard(absolute ?? path)}>
          Copy path
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The last two folders, which say the most, then the name. */
function FilePlace({ path }: Pick<ViewerShellProps, 'path'>) {
  const parts = path.split('/').filter(Boolean);
  const name = parts.pop() ?? path;
  return (
    <span className="flex max-w-[60%] min-w-0 items-center gap-1">
      {parts.length > 0 && (
        <span
          data-testid="viewer-shell-folder"
          className="flex min-w-0 shrink-[4] items-center gap-1 text-muted-foreground"
        >
          <Folder className="size-3.5 shrink-0" aria-hidden />
          {parts.slice(-2).map((folder, index) => (
            <span key={index} className="flex min-w-0 items-center gap-1">
              <FadeLabel>{folder}</FadeLabel>
              <ChevronRight className="size-3 shrink-0" aria-hidden />
            </span>
          ))}
        </span>
      )}
      <FadeLabel tooltip={path} className="font-medium">
        {name}
      </FadeLabel>
    </span>
  );
}

export function ViewerShell({ path, status, actions, children }: ViewerShellProps) {
  return (
    <div data-testid="viewer-shell" className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <div className="flex min-h-8 shrink-0 items-center gap-2 border-b border-border pr-1.5 pl-3 text-xs">
        <FilePlace path={path} />
        <FadeLabel className="flex-1 text-muted-foreground">
          <span data-testid="viewer-shell-status">{status}</span>
        </FadeLabel>
        {actions}
        <FileMenu path={path} />
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{children}</div>
    </div>
  );
}
