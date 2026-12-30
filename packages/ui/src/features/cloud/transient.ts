import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';

export function transientCloudFailure(error: unknown) {
  if (error instanceof CloudError) return error.status >= 500 || error.status === 408 || error.status === 429;
  return error instanceof TypeError;
}
