import type {
  ArtifactDraft,
  ArtifactDraftSummary,
  ArtifactPreview,
  CreateArtifactDraftInput,
  EditArtifactDraftInput,
  ImportArtifactDraftInput,
  MarkArtifactPublishedInput,
} from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';

export function createArtifactsApi(http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>) {
  /** Asks the daemon to download `url`; resolves once it can be shown or won't be. */
  async function prepareArtifactPreview(url: string): Promise<ArtifactPreview> {
    return http.request<ArtifactPreview>('POST', `${http.apiBase()}/api/artifacts/preview`, { url });
  }

  function draftsUrl(projectId: string, draftId?: string) {
    const base = `${http.apiBase()}/api/projects/${encodeURIComponent(projectId)}/artifact-drafts`;
    return draftId === undefined ? base : `${base}/${encodeURIComponent(draftId)}`;
  }

  return {
    prepareArtifactPreview,
    listArtifactDrafts(projectId: string) {
      return http.request<ArtifactDraftSummary[]>('GET', draftsUrl(projectId));
    },
    createArtifactDraft(projectId: string, input: CreateArtifactDraftInput) {
      return http.request<ArtifactDraft>('POST', draftsUrl(projectId), input);
    },
    getArtifactDraft(projectId: string, draftId: string) {
      return http.request<ArtifactDraft>('GET', draftsUrl(projectId, draftId));
    },
    editArtifactDraft(projectId: string, draftId: string, input: EditArtifactDraftInput) {
      return http.request<ArtifactDraft>('PATCH', draftsUrl(projectId, draftId), input);
    },
    importArtifactDraft(projectId: string, input: ImportArtifactDraftInput) {
      return http.request<ArtifactDraft>('POST', `${draftsUrl(projectId)}/import`, input);
    },
    markArtifactPublished(projectId: string, draftId: string, input: MarkArtifactPublishedInput) {
      return http.request<ArtifactDraft>('POST', `${draftsUrl(projectId, draftId)}/published`, input);
    },
  };
}
