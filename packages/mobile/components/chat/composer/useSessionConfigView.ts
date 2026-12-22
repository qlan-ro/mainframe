import { useMemo } from 'react';
import type { SessionConfigOption, SessionConfigValue } from '@qlan-ro/mainframe-types';
import { readSessionConfig, type SessionConfigView } from '@qlan-ro/mainframe-client-core/sessions/session-config-view';
import { useSessionConfigStore } from '../../../store/session-config';

const NO_PENDING: Readonly<Record<string, SessionConfigValue>> = {};

function withPending(
  options: readonly SessionConfigOption[],
  pending: Readonly<Record<string, SessionConfigValue>>,
): SessionConfigOption[] {
  return options.map((option) =>
    Object.prototype.hasOwnProperty.call(pending, option.configId)
      ? ({ ...option, currentValue: pending[option.configId], _meta: undefined } as SessionConfigOption)
      : option,
  );
}

/**
 * The chat's settings as its session lists them in the embedded page, with this device's unanswered
 * choices over them. Undefined until the page lists them for this chat on its own provider.
 */
export function useSessionConfigView(chatId: string, adapterId: string | undefined): SessionConfigView | undefined {
  const options = useSessionConfigStore((s) =>
    s.chatId === chatId && adapterId !== undefined && s.adapterId === adapterId ? s.options : null,
  );
  const pending = useSessionConfigStore((s) => (s.chatId === chatId ? s.pending : NO_PENDING));
  return useMemo(() => (options ? readSessionConfig(withPending(options, pending)) : undefined), [options, pending]);
}
