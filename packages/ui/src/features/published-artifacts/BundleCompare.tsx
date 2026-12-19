import { useMemo, useState } from 'react';
import { diffLines } from 'diff';
import type { CloudArtifactBundle } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import { decodeDraftFile } from '@/features/artifact-library/draft-files';
import { Choice } from './Fields';

function changes(before: CloudArtifactBundle, after: CloudArtifactBundle) {
  const prior = new Map(before.files.map((file) => [file.path, file.contentBase64]));
  const next = new Map(after.files.map((file) => [file.path, file.contentBase64]));
  return [...new Set([...prior.keys(), ...next.keys()])].sort().flatMap((path) => {
    const old = prior.get(path);
    const current = next.get(path);
    if (old === current) return [];
    return [{ path, old, current, label: old === undefined ? 'Added' : current === undefined ? 'Removed' : 'Changed' }];
  });
}

function FileChanges({ change }: { change: ReturnType<typeof changes>[number] }) {
  const { path, old, current } = change;
  const previous = old === undefined ? '' : decodeDraftFile(path, old).text;
  const next = current === undefined ? '' : decodeDraftFile(path, current).text;
  if (previous === null || next === null)
    return <p className="text-sm text-muted-foreground">Binary file {change.label.toLowerCase()}.</p>;
  const parts = diffLines(previous, next, { timeout: 100, maxEditLength: 4000 });
  if (!parts) return <p className="text-sm text-muted-foreground">This change is too large to show as a line diff.</p>;
  return (
    <pre className="max-h-64 overflow-auto rounded-md border border-border bg-muted/40 p-3 text-xs">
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

export function BundleCompare({ before, after }: { before: CloudArtifactBundle; after: CloudArtifactBundle }) {
  const [selected, setSelected] = useState('');
  const files = useMemo(() => changes(before, after), [before, after]);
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
          Entry point changed from {before.entrypoint} to {after.entrypoint}.
        </p>
      )}
      {change ? (
        <>
          <label className="flex flex-wrap items-center gap-2">
            Changed files
            <Choice
              data-testid="published-compare-file"
              value={change.path}
              onChange={(event) => setSelected(event.target.value)}
            >
              {files.map(({ path, label }) => (
                <option key={path} value={path}>
                  {label} · {path}
                </option>
              ))}
            </Choice>
          </label>
          <FileChanges change={change} />
        </>
      ) : (
        <p className="text-muted-foreground">The file contents are identical.</p>
      )}
    </div>
  );
}
