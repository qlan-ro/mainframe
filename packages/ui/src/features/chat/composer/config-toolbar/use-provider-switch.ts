'use client';

/**
 * useProviderSwitch — `POST /switch-provider` (C5). Picking another provider's
 * model switches the chat in place; the transcript marks the handoff. It asks
 * first only when the switch would end work the provider has scheduled.
 */
import { useCallback } from 'react';
import { SCHEDULED_WORK, type Chat, type SessionTuning } from '@qlan-ro/mainframe-types';
import { switchChatProvider } from '@/lib/api/chats';
import { ApiRequestError } from '@/lib/api/http';
import { requestConfirm } from '@/lib/confirm-bridge';
import { mfToast } from '@/lib/toast';

export interface ProviderSwitchRequest {
  adapterId: string;
  model: string;
  tuning?: SessionTuning;
}

const endsScheduled = (error: unknown): error is ApiRequestError =>
  error instanceof ApiRequestError && error.code === SCHEDULED_WORK;

const askToEndScheduled = (error: ApiRequestError) =>
  requestConfirm({
    title: 'Switch and end scheduled work?',
    body: error.message,
    confirmLabel: 'Switch',
    destructive: true,
    testid: 'provider-switch-scheduled',
  });

export function useProviderSwitch(
  chat: Chat | null,
  port: number | null,
  reconcile?: (chatId: string, request: () => Promise<Chat>) => Promise<void>,
): (req: ProviderSwitchRequest, onSettled?: () => void) => void {
  const chatId = chat?.id ?? null;
  return useCallback(
    (req, onSettled) => {
      if (chatId == null || port == null) {
        onSettled?.();
        return;
      }
      const send = async (body: ProviderSwitchRequest & { endScheduled?: boolean }) => {
        const request = () => switchChatProvider(port, chatId, body);
        await (reconcile ? reconcile(chatId, request) : request());
      };
      void send(req)
        .catch(async (err: unknown) => {
          if (!endsScheduled(err)) throw err;
          if (await askToEndScheduled(err)) await send({ ...req, endScheduled: true });
        })
        .catch((err: unknown) => {
          console.warn('[composer/useProviderSwitch] switch failed', { err });
          mfToast.error('Couldn’t switch the provider', {
            description: err instanceof Error ? err.message : String(err),
          });
        })
        .finally(onSettled);
    },
    [chatId, port, reconcile],
  );
}
