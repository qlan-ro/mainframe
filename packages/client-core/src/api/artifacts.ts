import type { ArtifactPreview } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';

export function createArtifactsApi(http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>) {
  /** Asks the daemon to download `url`; resolves once it can be shown or won't be. */
  async function prepareArtifactPreview(url: string): Promise<ArtifactPreview> {
    return http.request<ArtifactPreview>('POST', `${http.apiBase()}/api/artifacts/preview`, { url });
  }

  return { prepareArtifactPreview };
}
