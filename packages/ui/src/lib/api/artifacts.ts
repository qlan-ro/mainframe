import { createArtifactsApi } from '@qlan-ro/mainframe-client-core/api/artifacts';
import * as http from './http';

export const { prepareArtifactPreview } = createArtifactsApi(http);
