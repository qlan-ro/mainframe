import type { ArtifactDraft, ArtifactDraftSummary } from '@/lib/api/artifacts';
import { encodeTextToBase64 } from '../draft-files';

export const PROJECT_ID = 'proj-northwind';

export function makeDraft(overrides: Partial<ArtifactDraft> = {}): ArtifactDraft {
  return {
    id: 'draft-1',
    projectId: PROJECT_ID,
    title: 'Launch brief',
    entrypoint: 'index.html',
    revision: 1,
    createdAt: '2026-12-19T01:00:00Z',
    updatedAt: '2026-12-19T01:05:00Z',
    files: [
      { path: 'index.html', contentBase64: encodeTextToBase64('<h1>Hello</h1><script>window.x=1</script>') },
      { path: 'brief.md', contentBase64: encodeTextToBase64('# Launch Brief\nInitial headline') },
      { path: 'logo.png', contentBase64: btoa('fake-png') },
      { path: 'data.bin', contentBase64: btoa('abc\0def') },
    ],
    ...overrides,
  };
}

export function makeSummary(draft: ArtifactDraft): ArtifactDraftSummary {
  return {
    id: draft.id,
    projectId: draft.projectId,
    title: draft.title,
    entrypoint: draft.entrypoint,
    revision: draft.revision,
    createdAt: draft.createdAt,
    updatedAt: draft.updatedAt,
  };
}
