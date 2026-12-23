import { useMemo, useState } from 'react';
import { diffLines } from 'diff';
import type { CloudArtifactBundle } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import { decodeDraftFile } from '@/features/artifact-library/draft-files';
import { cn } from '@/lib/utils';
import { bundleChanges, type FileChange } from './bundle-changes';
import { ChangedFilePicker } from './ChangedFilePicker';

function FileChanges({ change, className }: { change: FileChange; className?: string }) {
  const { path, old, current } = change;
  const previous = old === undefined ? '' : decodeDraftFile(path, old).text;
  const next = current === undefined ? '' : decodeDraftFile(path, current).text;
  if (previous === null || next === null)
    return <p className="text-sm text-muted-foreground">Binary file {change.label.toLowerCase()}.</p>;
  const parts = diffLines(previous, next, { timeout: 100, maxEditLength: 4000 });
  if (!parts) return <p className="text-sm text-muted-foreground">This change is too large to show as a line diff.</p>;
  return (
    <pre className={cn('overflow-auto rounded-md border border-border bg-muted/40 p-3 text-xs', className)}>
      {parts.map(({ added, removed, value }, i) => (
        <span key={i} className={added ? 'block text-success' : removed ? 'block text-red' : 'block'}>
          {value
            .match(/[^\n]*\n|[^\n]+$/g)
            ?.map((line) => (added ? '+ ' : removed ? '− ' : '  ') + line)
            .join('')
            .replace(/\n$/, '')}
        </span>
      ))}
    </pre>
  );
}

interface Props {
  before: CloudArtifactBundle;
  after: CloudArtifactBundle;
  /** For the lines of the changed file. */
  diffClassName?: string;
}

export function BundleCompare({ before, after, diffClassName }: Props) {
  const [selected, setSelected] = useState('');
  const files = useMemo(() => bundleChanges(before.files, after.files), [before, after]);
  const change = files.find((item) => item.path === selected) ?? files[0];
  return (
    <div className="min-w-0 space-y-2 text-sm">
      {before.title !== after.title && (
        <p className="break-words">
          Title changed from {before.title} to {after.title}.
        </p>
      )}
      {before.entrypoint !== after.entrypoint && (
        <p className="break-all">
          {after.entrypoint} opens first instead of {before.entrypoint}.
        </p>
      )}
      {change ? (
        <>
          <ChangedFilePicker changes={files} path={change.path} onPath={setSelected} />
          <FileChanges change={change} className={diffClassName} />
        </>
      ) : (
        <p className="text-muted-foreground">The file contents are identical.</p>
      )}
    </div>
  );
}
