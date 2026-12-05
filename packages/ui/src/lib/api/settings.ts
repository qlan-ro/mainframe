import { createSettingsApi } from '@qlan-ro/mainframe-client-core/api/settings';
import * as http from './http';
export type { GeneralSettingsPatch } from '@qlan-ro/mainframe-client-core/api/settings';

export const {
  getProviderSettings,
  updateProviderSettings,
  getGeneralSettings,
  updateGeneralSettings,
  getConfigConflicts,
} = createSettingsApi(http);
