import { Code, ExternalLink, Loader2, RotateCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group';
import { useNativeFileAction } from '@/features/viewers/viewer-file-path';
import { emitSurfaceIntent } from '@/store/surface-intents';

interface ToolbarProps {
  path: string;
  verifiedPath?: string;
  /** The file is still being written, so there is nothing on disk to open. */
  writing?: boolean;
  reload: () => void;
}

function OpenInBrowser({ verifiedPath }: Pick<ToolbarProps, 'verifiedPath'>) {
  const { disabledReason: reason, run } = useNativeFileAction(verifiedPath ?? null, 'browser');
  return (
    <Hint label={reason ?? 'Open in browser'}>
      <span className="inline-flex">
        <InputGroupButton
          data-testid="html-open-in-browser"
          size="icon-xs"
          aria-label="Open in browser"
          aria-description={reason ?? undefined}
          disabled={!!reason}
          onClick={() => void run()}
        >
          <ExternalLink />
        </InputGroupButton>
      </span>
    </Hint>
  );
}

export function WorkspaceHtmlToolbar({ path, verifiedPath, writing = false, reload }: ToolbarProps) {
  return (
    <div className="flex h-9 shrink-0 items-center gap-2 border-b border-border bg-background px-2">
      <InputGroup className="ml-1 h-7 min-w-0 flex-1 rounded-md border-transparent bg-chrome-chip shadow-none dark:bg-chrome-chip">
        <InputGroupAddon>
          <Hint label="Reload">
            <InputGroupButton data-testid="html-reload" size="icon-xs" aria-label="Reload" onClick={reload}>
              <RotateCw className="size-4" />
            </InputGroupButton>
          </Hint>
        </InputGroupAddon>
        <InputGroupInput
          data-testid="html-location"
          value={path}
          readOnly
          spellCheck={false}
          aria-label="Document location"
          className="text-meta/[1.45] text-ink-secondary md:text-meta/[1.45]"
        />
        <InputGroupAddon align="inline-end">
          {writing && (
            <span role="status" className="flex items-center gap-1.5 text-meta text-muted-foreground">
              <Loader2 className="size-3.5 motion-safe:animate-spin" aria-hidden />
              Writing
            </span>
          )}
          <OpenInBrowser verifiedPath={verifiedPath} />
        </InputGroupAddon>
      </InputGroup>
      <Hint label="Open source">
        <Button
          data-testid="html-open-source"
          aria-label="Open source"
          variant="ghost"
          size="icon-xs"
          disabled={writing}
          onClick={() => emitSurfaceIntent({ type: 'open-file', path, resolved: true, source: true })}
        >
          <Code />
        </Button>
      </Hint>
    </div>
  );
}
