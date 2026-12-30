import { randomUUID } from 'expo-crypto';

export function createRequestId() {
  return randomUUID();
}
