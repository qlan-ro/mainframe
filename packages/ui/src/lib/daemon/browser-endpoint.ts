import type { ClientEndpoint } from '@qlan-ro/mainframe-client-core';
import { getActiveDaemon } from './active-daemon';
import { defaultSocketFactory } from './acp-client-defaults';

export const browserEndpoint: ClientEndpoint = {
  getBaseUrl: () => getActiveDaemon().baseUrl,
  getToken: () => getActiveDaemon().token,
  createSocket: defaultSocketFactory,
};
