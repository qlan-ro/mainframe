import { useMemo, useState } from 'react';
import type { CloudArtifactBundle } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import { DraftPreview } from '@/features/artifact-library/DraftPreview';
import { decodeDraftFile, formatByteSize } from '@/features/artifact-library/draft-files';
import { Choice } from './Fields';

function BundleFile({ bundle, file }: { bundle: CloudArtifactBundle; file: CloudArtifactBundle['files'][number] }) {
  const decoded = useMemo(() => decodeDraftFile(file.path, file.contentBase64), [file]);
  return <DraftPreview bundle={bundle} file={file} decoded={decoded} />;
}

export function BundlePreview({ bundle }: { bundle: CloudArtifactBundle }) {
  const [path, setPath] = useState('');
  const file = bundle.files.find((item) => item.path === (path || bundle.entrypoint)) ?? bundle.files[0];
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
      <label className="flex flex-wrap items-center gap-2 text-sm">
        File
        <Choice
          label="File"
          testId="published-file"
          options={bundle.files.map(({ path }) => ({
            value: path,
            label: path === bundle.entrypoint ? `${path} (opens first)` : path,
          }))}
          value={file?.path ?? ''}
          onChange={setPath}
        />
      </label>
      {file ? (
        <div className="flex h-72 min-h-0 flex-col overflow-hidden rounded-md border border-border">
          <BundleFile key={file.path} bundle={bundle} file={file} />
        </div>
      ) : (
        <p>No files.</p>
      )}
    </div>
  );
}

export function BundleFiles({ bundle }: { bundle: CloudArtifactBundle }) {
  const sizes = useMemo(
    () => bundle.files.map((file) => formatByteSize(decodeDraftFile(file.path, file.contentBase64).byteLength)),
    [bundle],
  );
  return (
    <ul className="divide-y divide-border rounded-md border border-border">
      {bundle.files.map((file, index) => (
        <li className="flex justify-between gap-3 px-3 py-1.5" key={file.path}>
          <span className="break-all">
            {file.path}
            {bundle.files.length > 1 && file.path === bundle.entrypoint && (
              <span className="ml-2 text-xs text-muted-foreground">Opens first</span>
            )}
          </span>
          <span className="shrink-0 text-muted-foreground">{sizes[index]}</span>
        </li>
      ))}
    </ul>
  );
}
