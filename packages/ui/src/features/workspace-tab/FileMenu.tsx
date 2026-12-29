import type { ReactNode } from 'react';
import { Ellipsis } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { useNativeFileAction, useViewerAbsolutePath } from '@/features/viewers/viewer-file-path';
import { writeToClipboard } from '@/lib/editor/copy-reference';
import { emitSurfaceIntent } from '@/store/surface-intents';

/** The … at the right end of a tab's bar. */
export function TabMenu({ testId, children }: { testId: string; children: ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-xs" data-testid={testId} aria-label="More" className="text-ink-secondary">
          <Ellipsis className="size-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function FileMenu({ path }: { path: string }) {
  const reveal = useNativeFileAction(path, 'reveal');
  const open = useNativeFileAction(path, 'open');
  const absolute = useViewerAbsolutePath(path);
  return (
    <TabMenu testId="viewer-menu">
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
    </TabMenu>
  );
}
