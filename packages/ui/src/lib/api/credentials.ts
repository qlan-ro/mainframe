import { createCredentialsApi } from '@qlan-ro/mainframe-client-core/api/credentials';
import * as http from './http';

export const credentialsApi = createCredentialsApi(http);
