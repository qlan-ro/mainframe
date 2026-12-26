/** Which releases this computer's app gets. The updater asks the local daemon, whichever worker is active. */
import { createHttpClient } from '@qlan-ro/mainframe-client-core/api/http';
import { createSettingsApi } from '@qlan-ro/mainframe-client-core/api/settings';
import type { UpdateChannel } from '@qlan-ro/mainframe-types';
import { getHost } from '@/lib/host';
import { browserFetch } from './browser-fetch';

async function localSettings() {
  const port = await getHost().daemon.port();
  const http = createHttpClient({ getBaseUrl: () => `http://127.0.0.1:${port}`, getToken: () => null }, browserFetch);
  const api = createSettingsApi(http);
  return {
    read: () => api.getGeneralSettings(port),
    write: (updateChannel: UpdateChannel) => api.updateGeneralSettings(port, { updateChannel }),
  };
}

export const getUpdateChannel = async () => (await (await localSettings()).read()).updateChannel;
export const saveUpdateChannel = async (channel: UpdateChannel) => (await localSettings()).write(channel);
