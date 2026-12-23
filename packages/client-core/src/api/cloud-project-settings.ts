import { cloudRequester, type CloudTransport } from './cloud';

export type CloudProjectSettings = {
  /** Whether members may use live voice with the project's shared bots. Off until the owner allows it. */
  sharedBotVoice: boolean;
  revision: number;
};

function path(projectId: string) {
  if (!projectId || projectId === '.' || projectId === '..') throw new Error('Missing or invalid Cloud ID.');
  return `/v1/projects/${encodeURIComponent(projectId)}/settings`;
}

export function createCloudProjectSettingsApi(transport: CloudTransport, projectId: string) {
  const request = cloudRequester(transport);
  return {
    read: () => request<CloudProjectSettings>(path(projectId)),
    /** Owner only. Send the revision that was read; an older one gets 409 `stale_revision`. */
    save: ({ sharedBotVoice, revision }: CloudProjectSettings) =>
      request<CloudProjectSettings>(path(projectId), 'PUT', { sharedBotVoice, revision }),
  };
}
