import type { ProviderConfig, ProviderConfigUpdate, GeneralConfig, GeneralConfigPatch } from '@qlan-ro/mainframe-types';
import { GeneralConfigSchema, GeneralConfigPatchSchema } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';

export type GeneralSettingsPatch = GeneralConfigPatch;

export function createSettingsApi(
  http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request' | 'requestEmpty'>,
) {
  function asRecord(data: unknown): Record<string, unknown> {
    if (data == null || typeof data !== 'object') throw new Error('settings: expected an object response');
    return data as Record<string, unknown>;
  }

  async function getProviderSettings(port: number): Promise<Record<string, ProviderConfig>> {
    const data = await http.request<unknown>('GET', `${http.apiBase(port)}/api/settings/providers`);
    return asRecord(data) as Record<string, ProviderConfig>;
  }

  function updateProviderSettings(port: number, adapterId: string, patch: ProviderConfigUpdate): Promise<void> {
    return http.requestEmpty('PUT', `${http.apiBase(port)}/api/settings/providers/${adapterId}`, patch);
  }

  async function getGeneralSettings(port: number): Promise<GeneralConfig> {
    return GeneralConfigSchema.parse(await http.request<unknown>('GET', `${http.apiBase(port)}/api/settings/general`));
  }

  async function updateGeneralSettings(port: number, patch: GeneralSettingsPatch): Promise<void> {
    return http.requestEmpty(
      'PUT',
      `${http.apiBase(port)}/api/settings/general`,
      GeneralConfigPatchSchema.parse(patch),
    );
  }

  async function getConfigConflicts(port: number, adapterId: string): Promise<string[]> {
    const data = asRecord(
      await http.request<unknown>('GET', `${http.apiBase(port)}/api/adapters/${adapterId}/config-conflicts`),
    );
    if (!Array.isArray(data.conflicts)) throw new Error('settings: malformed conflicts');
    return data.conflicts as string[];
  }

  return { getProviderSettings, updateProviderSettings, getGeneralSettings, updateGeneralSettings, getConfigConflicts };
}
