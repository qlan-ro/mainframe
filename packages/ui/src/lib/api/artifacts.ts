import { createArtifactsApi } from '@qlan-ro/mainframe-client-core/api/artifacts';
import * as http from './http';

export { createArtifactsApi };
export type {
  ArtifactDraft,
  ArtifactDraftFile,
  ArtifactDraftSummary,
  ArtifactPreview,
  CreateArtifactDraftInput,
  EditArtifactDraftInput,
} from '@qlan-ro/mainframe-types';

export const {
  prepareArtifactPreview,
  listArtifactDrafts,
  createArtifactDraft,
  getArtifactDraft,
  editArtifactDraft,
} = createArtifactsApi(http);
