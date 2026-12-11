import { browserQuery } from './browser-query';
import { createAdaptersApi } from '@qlan-ro/mainframe-client-core/api/adapters';
import * as http from './http';

export const { getAdapters, getEffectiveModel, getConfiguredEffort } = createAdaptersApi(http, browserQuery);
