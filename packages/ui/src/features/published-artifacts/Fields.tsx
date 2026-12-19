import type { ComponentProps } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { CloudArtifactFolder } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';

export function Choice({ className, ...props }: ComponentProps<'select'>) {
  return (
    <select
      className={cn(
        'h-8 min-w-0 max-w-full rounded-md border border-input bg-background px-2 text-sm focus-visible:focus-line-inset',
        className,
      )}
      {...props}
    />
  );
}

export function FolderOptions({ folders }: { folders: CloudArtifactFolder[] }) {
  return (
    <>
      <option value="">Shared library</option>
      {folders.map((folder) => (
        <option key={folder.id} value={folder.id}>
          {folder.name}
        </option>
      ))}
    </>
  );
}

export function ReadState({ error, retry }: { error?: string; retry: () => void }) {
  return error ? (
    <div className="space-y-2">
      <p role="alert" className="text-sm text-fail">
        {error}
      </p>
      <Button size="sm" variant="outline" data-testid="published-retry" onClick={retry}>
        Retry
      </Button>
    </div>
  ) : (
    <p role="status" className="text-sm text-muted-foreground">
      Loading…
    </p>
  );
}

export function ActionError({ error }: { error: string }) {
  return error ? (
    <p role="alert" className="break-words text-sm text-fail">
      {error}
    </p>
  ) : null;
}
