import { ChangeBadge } from '@/features/shared/ChangeBadge';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import type { WorkingChangeFile } from '@/features/review/use-working-changes';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { lastSegment } from './file-tree-utils';
import { dirOf } from './use-file-search';

interface ChangedFilesProps {
  files: WorkingChangeFile[];
  active: string | null;
  /** The name of the folder they are in, which heads the files at its top. */
  rootName: string;
}

export function ChangedFiles({ files, active, rootName }: ChangedFilesProps) {
  const groups = new Map<string, WorkingChangeFile[]>();
  for (const file of files) {
    const dir = dirOf(file.path);
    const group = groups.get(dir) ?? [];
    group.push(file);
    groups.set(dir, group);
  }
  return (
    <div data-testid="files-changes" className="min-h-0 overflow-auto px-1.5">
      {[...groups].map(([dir, entries]) => (
        <section key={dir}>
          <FadeLabel className="block px-1.5 py-2 text-xs font-medium text-muted-foreground">
            {dir === '.' ? rootName : dir}
          </FadeLabel>
          {entries.map((file) => (
            <Button
              variant="ghost"
              key={file.path}
              data-testid={`files-change-${file.path}`}
              className="h-7 w-full justify-start gap-1.5 px-1.5 text-small font-normal aria-current:bg-chrome-selected"
              aria-current={file.path === active}
              onClick={() => emitSurfaceIntent({ type: 'open-diff', path: file.path })}
            >
              {file.status && <ChangeBadge status={file.status} aria-label={file.status} />}
              <FadeLabel className="flex-1 text-left">{lastSegment(file.path)}</FadeLabel>
              {!!file.additions && <span className="font-mono text-xs text-success">+{file.additions}</span>}
              {!!file.deletions && <span className="font-mono text-xs text-red">−{file.deletions}</span>}
            </Button>
          ))}
        </section>
      ))}
    </div>
  );
}
