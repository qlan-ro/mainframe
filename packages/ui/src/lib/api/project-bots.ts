import { createProjectBotsApi } from '@qlan-ro/mainframe-client-core/api/project-bots';
import * as http from './http';

export const projectBots = createProjectBotsApi(http);
