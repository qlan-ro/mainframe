import { createDiskApi } from '@qlan-ro/mainframe-client-core/api/disk';
import * as http from './http';

export const { readDiskSpace, readWorktreeSpace, deleteUnusedWorktree } = createDiskApi(http);
