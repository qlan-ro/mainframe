import { createCliUpdateApi } from '@qlan-ro/mainframe-client-core/api/cli-update';
import * as http from './http';

export const { getProviderCliStatuses, checkProviderCliUpdate, updateProviderCli } = createCliUpdateApi(http);
