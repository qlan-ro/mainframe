import { drop, REMOVABLE } from '../outbox/outbox';
import type { PromptRemedy } from '@qlan-ro/mainframe-types';
import { useChatExtras } from '../runtime/chat-extras';

interface SendFailureNoticeProps {
  readonly error: string;
  readonly clientId?: string;
  readonly remedy?: PromptRemedy;
  /** Its prompt went out and no answer came back. */
  readonly deliveryUnknown?: boolean;
}

/**
 * The failed optimistic send's footer, where no message box shows it (the phone): the reason, Retry, Remove, and
 * the remedy the daemon offered for the refusal (Unarchive, for a Codex thread archived in Codex).
 */
export function SendFailureNotice({ error, clientId, remedy, deliveryUnknown }: SendFailureNoticeProps) {
  const chatExtras = useChatExtras();
  const canResend = clientId != null && chatExtras != null;
  // A retry that fails says so in this notice again.
  const resend = async (withRemedy?: PromptRemedy) => {
    if (clientId == null) return;
    try {
      await (withRemedy ? chatExtras?.retryMessage(clientId, withRemedy) : chatExtras?.retryMessage(clientId));
    } catch (error) {
      console.warn('[chat] retry failed', error);
    }
  };
  return (
    <div className="flex flex-col items-end gap-1">
      <div data-send-failure-actions className="flex flex-wrap items-center justify-end gap-x-2">
        <span data-testid="chat-user-message-send-failed" className="text-xs text-fail">
          {deliveryUnknown ? 'Not confirmed' : 'Failed to send'}
        </span>
        {canResend && remedy === 'unarchive_native_session' && (
          <button
            type="button"
            data-testid="chat-user-message-unarchive"
            title="Unarchive this chat's thread in the provider, then send again"
            onClick={() => void resend(remedy)}
            className="text-xs font-medium text-accent-ink hover:underline"
          >
            Unarchive
          </button>
        )}
        {canResend && (
          <button
            type="button"
            data-testid="chat-user-message-retry"
            onClick={() => void resend()}
            className="text-xs font-medium text-accent-ink hover:underline"
          >
            Retry
          </button>
        )}
        {canResend && (
          <button
            type="button"
            data-testid="chat-user-message-remove"
            onClick={() => drop(clientId, REMOVABLE)}
            className="text-xs font-medium text-accent-ink hover:underline"
          >
            Remove
          </button>
        )}
      </div>
      <p
        data-testid="chat-user-message-send-error"
        className="max-w-[470px] wrap-break-word text-right text-xs text-muted-foreground"
      >
        {error}
      </p>
    </div>
  );
}
