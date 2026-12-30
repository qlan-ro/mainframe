/** Replaces the value a service refused, in the approval window, then has the chat's agent try once more. */
import { create } from 'zustand';
import type { Credential } from '@qlan-ro/mainframe-types';
import { credentialsApi } from '@/lib/api/credentials';
import { mfToast } from '@/lib/toast';
import { askFor, wasApplied, whenOver } from './requests';
import { reviewRequest } from './review-request';

/** The refused calls the person is done with, and the request that replaces a key. Until the app closes. */
export const useRefusedKeys = create<{ settled: ReadonlySet<string>; asked: Record<string, string> }>(() => ({
  settled: new Set(),
  asked: {},
}));

export const settleRefusal = (callId: string) =>
  useRefusedKeys.setState(({ settled }) => ({ settled: new Set(settled).add(callId) }));

const setAsked = (callId: string, requestId?: string) =>
  useRefusedKeys.setState(({ asked: { [callId]: _over, ...asked } }) => ({
    asked: requestId === undefined ? asked : { ...asked, [callId]: requestId },
  }));

/** The chat may be off screen by the time the window is answered, so nothing here belongs to a component. */
async function retryWhenReplaced(callId: string, chatId: string, { id, name }: Credential, requestId: string) {
  const over = await whenOver(requestId);
  setAsked(callId);
  try {
    if (!over || !(await wasApplied(over))) return;
    settleRefusal(callId);
    await credentialsApi.retry(id, chatId);
  } catch {
    mfToast.error(`The agent didn’t try again with “${name}”`, {
      description: 'If you replaced the key, tell the agent to try again.',
    });
  }
}

export async function replaceKey(callId: string, chatId: string, credential: Credential): Promise<void> {
  const open = useRefusedKeys.getState().asked[callId];
  if (open) return reviewRequest(open);
  const request = await askFor({ action: 'replace_value', credentialId: credential.id });
  setAsked(callId, request.id);
  void retryWhenReplaced(callId, chatId, credential, request.id);
  await reviewRequest(request.id);
}
