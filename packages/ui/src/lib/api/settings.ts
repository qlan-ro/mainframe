import { inProjectWorkspace } from '@/lib/daemon/workspace';
import { createSettingsApi } from '@qlan-ro/mainframe-client-core/api/settings';
import * as http from './http';
export type { GeneralSettingsPatch } from '@qlan-ro/mainframe-client-core/api/settings';

export const {
  getProviderSettings: readProviderSettings,
  updateProviderSettings,
  getGeneralSettings,
  updateGeneralSettings,
  getConfigConflicts,
} = createSettingsApi(http);

export function getProviderSettings(port: number): ReturnType<typeof readProviderSettings> {
  return inProjectWorkspace() ? Promise.resolve({}) : readProviderSettings(port);
}
