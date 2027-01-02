import { createDiskApi } from '@qlan-ro/mainframe-client-core/api/disk';
import * as http from './http';

export const {
  readDiskSpace,
  readOlderStores,
  readWorktreeSpace,
  deleteUnusedWorktree,
  readClaudeChats,
  keepClaudeChats,
} = createDiskApi(http);
