import type {
  ArtifactDraft,
  ArtifactDraftPrevious,
  ArtifactDraftSummary,
  ArtifactPreview,
  CreateArtifactDraftInput,
  DecideArtifactDraftInput,
  EditArtifactDraftInput,
  ImportArtifactDraftInput,
  MarkArtifactPublishedInput,
  RenameArtifactDraftInput,
} from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';

export function createArtifactsApi(
  http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request' | 'requestEmpty'>,
) {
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
    renameArtifactDraft(projectId: string, draftId: string, input: RenameArtifactDraftInput) {
      return http.request<ArtifactDraft>('PATCH', draftsUrl(projectId, draftId), input);
    },
    /** Never touches a published artifact. */
    deleteArtifactDraft(projectId: string, draftId: string) {
      return http.requestEmpty('DELETE', draftsUrl(projectId, draftId));
    },
    /** The files the agent's change replaced. Answers 409 `no_agent_change` once it is decided. */
    getPreviousArtifactDraft(projectId: string, draftId: string) {
      return http.request<ArtifactDraftPrevious>('GET', `${draftsUrl(projectId, draftId)}/previous`);
    },
    undoAgentChange(projectId: string, draftId: string, input: DecideArtifactDraftInput) {
      return http.request<ArtifactDraft>('POST', `${draftsUrl(projectId, draftId)}/undo`, input);
    },
    keepAgentChange(projectId: string, draftId: string, input: DecideArtifactDraftInput) {
      return http.request<ArtifactDraft>('POST', `${draftsUrl(projectId, draftId)}/keep`, input);
    },
    importArtifactDraft(projectId: string, input: ImportArtifactDraftInput) {
      return http.request<ArtifactDraft>('POST', `${draftsUrl(projectId)}/import`, input);
    },
    markArtifactPublished(projectId: string, draftId: string, input: MarkArtifactPublishedInput) {
      return http.request<ArtifactDraft>('POST', `${draftsUrl(projectId, draftId)}/published`, input);
    },
  };
}
