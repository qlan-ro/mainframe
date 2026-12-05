import { createContextApi } from '@qlan-ro/mainframe-client-core/api/context';
import * as http from './http';

export const { getSessionContext, getContextBreakdown } = createContextApi(http);
