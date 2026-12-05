import { createSetupAdvisorApi } from '@qlan-ro/mainframe-client-core/api/setup-advisor';
import * as http from './http';

export const { getAutomationRecommendations } = createSetupAdvisorApi(http);
