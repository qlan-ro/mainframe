import { createArtifactsApi } from '@qlan-ro/mainframe-client-core/api/artifacts';
import * as http from './http';

export { createArtifactsApi };
export type {
  ArtifactDraft,
  ArtifactDraftBase,
  ArtifactDraftFile,
  ArtifactDraftPrevious,
  ArtifactDraftSummary,
  ArtifactPreview,
  CreateArtifactDraftInput,
  DecideArtifactDraftInput,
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
  deleteArtifactDraft,
  getPreviousArtifactDraft,
  undoAgentChange,
  keepAgentChange,
  importArtifactDraft,
  markArtifactPublished,
} = createArtifactsApi(http);
