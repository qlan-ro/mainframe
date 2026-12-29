import { Download } from 'lucide-react';
import type { CloudArtifactBundle } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import { artifactPage } from '@/features/page-file/one-page';
import { SaveToDownloads } from '@/features/page-file/SaveToDownloads';
import type { DecodedDraftFile } from './draft-files';

export interface ArtifactFile {
  title: string;
  bundle: CloudArtifactBundle;
  file: DecodedDraftFile;
  /** What the person typed and hasn't saved. */
  edited?: string;
}

function toSave({ title, bundle, file, edited }: ArtifactFile) {
  const text = edited ?? file.text;
  if (text === null) return;
  const name = file.path.split('/').pop()!;
  const dot = name.lastIndexOf('.');
  const ending = dot > 0 ? name.slice(dot) : '';
  return {
    title: file.path === bundle.entrypoint ? title : name.slice(0, name.length - ending.length),
    ending,
    content: () => (file.previewKind === 'html' ? artifactPage(bundle, file.path, text) : text),
  };
}

export function SaveArtifactFile({ testId, ...artifact }: ArtifactFile & { testId: string }) {
  return (
    <SaveToDownloads
      page={toSave(artifact)}
      reason="Only pages and text files can be saved"
      testId={testId}
      icon={<Download />}
    />
  );
}
