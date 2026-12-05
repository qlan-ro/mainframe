import { createLaunchApi } from '@qlan-ro/mainframe-client-core/api/launch';
import * as http from './http';
export type { LaunchOutputEntry, LaunchStatusData } from '@qlan-ro/mainframe-client-core/api/launch';

export const { fetchLaunchStatuses, fetchLaunchConfigs, startLaunchConfig, stopLaunchConfig } = createLaunchApi(http);
