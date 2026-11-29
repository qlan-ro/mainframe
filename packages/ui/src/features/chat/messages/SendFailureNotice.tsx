import type { PromptRemedy } from '@qlan-ro/mainframe-types';
import { useChatExtras } from '../runtime/chat-extras';

interface SendFailureNoticeProps {
  readonly error: string;
  readonly clientId?: string;
  readonly remedy?: PromptRemedy;
  /** The failed send's attachments went back into the composer. */
  readonly attachmentsRestored?: boolean;
  readonly uncertainDelivery?: boolean;
}

export function SendFailureNotice({
  error,
  clientId,
  remedy,
  attachmentsRestored,
  uncertainDelivery,
}: SendFailureNoticeProps) {
  const chatExtras = useChatExtras();
  const canResend = clientId != null && chatExtras != null && !attachmentsRestored && !uncertainDelivery;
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
      <div className="flex items-center gap-2">
        <span data-testid="chat-user-message-send-failed" className="text-xs text-fail">
          {uncertainDelivery ? 'Uncertain' : 'Failed to send'}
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
      </div>
      <p
        data-testid="chat-user-message-send-error"
        className="max-w-[470px] wrap-break-word text-right text-xs text-muted-foreground"
      >
        {uncertainDelivery
          ? 'The agent may have received this message. Check the conversation before sending it again.'
          : error}
      </p>
    </div>
  );
}
