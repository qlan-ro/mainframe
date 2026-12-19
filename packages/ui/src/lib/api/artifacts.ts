import { createArtifactsApi } from '@qlan-ro/mainframe-client-core/api/artifacts';
import * as http from './http';

export { createArtifactsApi };
export type {
  ArtifactDraft,
  ArtifactDraftBase,
  ArtifactDraftFile,
  ArtifactDraftSummary,
  ArtifactPreview,
  CreateArtifactDraftInput,
  EditArtifactDraftInput,
  ImportArtifactDraftInput,
  MarkArtifactPublishedInput,
} from '@qlan-ro/mainframe-types';

export const {
  prepareArtifactPreview,
  listArtifactDrafts,
  createArtifactDraft,
  getArtifactDraft,
  editArtifactDraft,
  importArtifactDraft,
  markArtifactPublished,
} = createArtifactsApi(http);
