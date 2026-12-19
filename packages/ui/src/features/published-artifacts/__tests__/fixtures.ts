import type { CloudArtifactSnapshot } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import type { ArtifactDraft } from '@/lib/api/artifacts';

export const now = '2026-12-19T13:00:00Z';
export const draft: ArtifactDraft = {
  id: 'draft',
  projectId: 'project',
  revision: 1,
  title: 'Release notes',
  entrypoint: 'main.txt',
  createdAt: now,
  updatedAt: now,
  files: [{ path: 'main.txt', contentBase64: btoa('Private draft') }],
};

export function snapshot(version: number, latestVersion = version): CloudArtifactSnapshot {
  return {
    artifact: {
      id: 'shared',
      projectId: 'project',
      title: draft.title,
      folderId: null,
      archived: false,
      latestVersion,
      authorId: 'member',
      publishedAt: now,
    },
    version: { artifactId: 'shared', version, authorId: 'member', createdAt: now, note: '', overwrite: false },
    bundle: {
      title: draft.title,
      entrypoint: 'main.txt',
      files: [{ path: 'main.txt', contentBase64: btoa(`Published v${version}`) }],
    },
    issueIds: [],
    comments: [],
    reviews: [],
  };
}
