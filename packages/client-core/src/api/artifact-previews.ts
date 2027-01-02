import type {
  ArtifactPreviewPermissions,
  ArtifactPreviewTarget,
  ArtifactPreviewTicket,
  OpenArtifactPreviewInput,
} from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';
import { PREVIEW_DOCUMENTS } from './html-previews';

type Http = Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request' | 'requestEmpty'>;

export function createArtifactPreviewsApi(http: Http, projectId: string) {
  const root = () => `${http.apiBase()}/api/projects/${encodeURIComponent(projectId)}/artifact-previews`;
  const url = ({ kind, id, version }: ArtifactPreviewTarget) =>
    `${root()}/${kind}/${encodeURIComponent(id)}/${version}`;
  return {
    getPreviewPermissions: (target: ArtifactPreviewTarget) =>
      http.request<ArtifactPreviewPermissions>('GET', `${url(target)}/permissions`),
    setPreviewPermissions: (
      target: ArtifactPreviewTarget,
      { network, savedData, actions }: ArtifactPreviewPermissions,
    ) => http.request<ArtifactPreviewPermissions>('PUT', `${url(target)}/permissions`, { network, savedData, actions }),
    savePreviewData: (target: ArtifactPreviewTarget, data: Record<string, string | null>) =>
      http.requestEmpty('PUT', `${url(target)}/data`, { data }),
    /** The iframe `src` for one load, and the `sandbox` it needs. */
    async openPreview(target: ArtifactPreviewTarget, input: OpenArtifactPreviewInput = {}) {
      const { ticket, ...rest } = await http.request<ArtifactPreviewTicket>('POST', url(target), input);
      return {
        ...rest,
        src: `${http.apiBase()}${PREVIEW_DOCUMENTS}artifact/page?ticket=${encodeURIComponent(ticket)}`,
      };
    },
  };
}
