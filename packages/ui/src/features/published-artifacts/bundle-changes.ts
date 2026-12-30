import type { ArtifactDraftFile } from '@/lib/api/artifacts';

export interface FileChange {
  path: string;
  /** Base64, like the files. Absent on the side where the file doesn't exist. */
  old?: string;
  current?: string;
  label: 'Added' | 'Removed' | 'Changed';
}

export function bundleChanges(before: ArtifactDraftFile[], after: ArtifactDraftFile[]): FileChange[] {
  const prior = new Map(before.map((file) => [file.path, file.contentBase64]));
  const next = new Map(after.map((file) => [file.path, file.contentBase64]));
  return [...new Set([...prior.keys(), ...next.keys()])].sort().flatMap((path) => {
    const old = prior.get(path);
    const current = next.get(path);
    if (old === current) return [];
    return [{ path, old, current, label: old === undefined ? 'Added' : current === undefined ? 'Removed' : 'Changed' }];
  });
}
