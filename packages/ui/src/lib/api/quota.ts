import { createQuotaApi } from '@qlan-ro/mainframe-client-core/api/quota';
import * as http from './http';

export const { getQuota, refreshQuota } = createQuotaApi(http);
