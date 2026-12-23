import { createArtifactPreviewsApi } from '@qlan-ro/mainframe-client-core/api/artifact-previews';
import * as http from './http';

export type ArtifactPreviewsApi = ReturnType<typeof createArtifactPreviewsApi>;

/** Interactive previews on the worker the app is connected to. */
export const artifactPreviews = (projectId: string) => createArtifactPreviewsApi(http, projectId);
