import { browserFetch } from './browser-fetch';
import { createHttpClient } from '@qlan-ro/mainframe-client-core/api/http';
import { browserEndpoint } from '../daemon/browser-endpoint';
import { getActiveDaemon } from '../daemon/active-daemon';
import { clearAuthFailure, markAuthFailure } from '../daemon/auth-failure-store';

export { ApiRequestError, expectField } from '@qlan-ro/mainframe-client-core/api/http';
export type { ApiErrorDetail } from '@qlan-ro/mainframe-client-core/api/http';

export const { apiBase, authHeaders, request, requestEmpty, requestNoContent, requestPlugin, requestPluginNoContent } =
  createHttpClient(browserEndpoint, async (url, init) => {
    const { kind, id } = getActiveDaemon();
    const res = await browserFetch(url, init);
    if (kind === 'remote') {
      if (res.status === 401) markAuthFailure(id);
      else if (res.ok) clearAuthFailure(id);
    }
    return res;
  });
