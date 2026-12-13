import { createWorkspaceHtmlApi } from '@qlan-ro/mainframe-client-core/api/workspace-html';
import { browserEndpoint } from '../daemon/browser-endpoint';
import { browserFetch } from './browser-fetch';

export const { getWorkspaceHtmlPreview, getWorkspaceHtmlSource } = createWorkspaceHtmlApi(
  browserEndpoint,
  browserFetch,
);
