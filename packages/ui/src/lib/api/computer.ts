import { createComputerApi } from '@qlan-ro/mainframe-client-core/api/computer';
import * as http from './http';

export const computerApi = createComputerApi(http);
