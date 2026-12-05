import { createAdaptersApi } from '@qlan-ro/mainframe-client-core/api/adapters';
import * as http from './http';

export const { getAdapters, getEffectiveModel } = createAdaptersApi(http, (init) => new URLSearchParams(init));
