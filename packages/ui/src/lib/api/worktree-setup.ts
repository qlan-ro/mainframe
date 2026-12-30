import { createWorktreeSetupApi } from '@qlan-ro/mainframe-client-core/api/worktree-setup';
import * as http from './http';

export const { readWorktreeContents, keepWorktreeContents, readWorktreeSetup, retryWorktreeSetup, startWithoutSetup } =
  createWorktreeSetupApi(http);
