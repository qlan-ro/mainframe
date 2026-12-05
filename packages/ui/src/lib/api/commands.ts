import { createCommandsApi } from '@qlan-ro/mainframe-client-core/api/commands';
import * as http from './http';

export const { getCommands } = createCommandsApi(http);
