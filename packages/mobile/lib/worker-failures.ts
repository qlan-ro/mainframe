import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';

export class PairingChangedError extends Error {}
export class ConversationUnavailableError extends Error {}

export function pairingRejected(error: unknown) {
  return error instanceof ApiRequestError && error.status === 401;
}

export function directoryDenied(error: unknown) {
  return error instanceof ApiRequestError && [403, 404].includes(error.status);
}

export type OpenFailure = 'offline' | 'unavailable' | 'repair';

export function openFailure(error: unknown): OpenFailure {
  if (error instanceof PairingChangedError || pairingRejected(error)) return 'repair';
  if (error instanceof ConversationUnavailableError || directoryDenied(error)) return 'unavailable';
  return 'offline';
}
