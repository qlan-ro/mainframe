import { browserQuery } from './browser-query';
import { createSkillsApi } from '@qlan-ro/mainframe-client-core/api/skills';
import * as http from './http';

export const { getSkills } = createSkillsApi(http, browserQuery);
