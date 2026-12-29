import { useState } from 'react';
import { UsersIcon } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { SendButton } from '../chat/composer/send/SendButton';
import { StopButton, StopShortcut } from '../chat/composer/send/StopButton';
import { SharedBotVoiceButton, SharedBotVoicePanel, useSendAloud, type SharedBotVoice } from '../voice/SharedBotVoice';
import { InputGroup, InputGroupAddon, InputGroupTextarea } from '@/components/ui/input-group';
import { attemptId, clearDraft, setDraft, useDraft } from './drafts';
import { useBotStop } from './use-bot-stop';
import { errorText } from '@qlan-ro/mainframe-client-core/api/shared-bot-types';

type Props = {
  draft: string;
  botName: string;
  readers: string;
  busy: boolean;
  send: (question: string, requestId: string) => Promise<void>;
  stop: () => Promise<void>;
  voice: SharedBotVoice;
};

function useSubmit(draft: string, blocked: boolean, send: Props['send']) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  async function submit(question: string) {
    if (blocked || sending) return;
    const requestId = attemptId(draft);
    setSending(true);
    setError('');
    try {
      await send(question, requestId);
      clearDraft(draft, question);
    } catch (failure) {
      setError(errorText(failure, 'Couldn’t send. Your message is still here.'));
    } finally {
      setSending(false);
    }
  }
  return { sending, error, submit };
}

export function BotComposer({ draft, botName, readers, busy, send, stop, voice }: Props) {
  const text = useDraft(draft);
  const { sending, error, submit } = useSubmit(draft, busy || !text.trim(), send);
  const blocked = sending || busy || !text.trim();
  const run = useBotStop(busy, stop);
  const sendAloud = useSendAloud(voice);
  const press = () => {
    if (blocked) return;
    // What the bot refuses after voice took it comes back to this box.
    if (sendAloud?.(text)) clearDraft(draft, text);
    else void submit(text);
  };
  return (
    <form
      className="grid gap-2"
      data-focus-home="textarea"
      onSubmit={(event) => {
        event.preventDefault();
        press();
      }}
    >
      {!sendAloud && (
        <p className="flex items-center gap-1.5 text-meta text-muted-foreground" data-testid="shared-bot-audience">
          <UsersIcon className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0">{readers} can read this conversation, and so can people added later.</span>
        </p>
      )}
      <InputGroup className="flex-col items-stretch rounded-[16px] border-0 bg-card px-2 py-1.5 shadow-card dark:bg-card">
        <InputGroupAddon align="block-start" className="block p-0 font-normal empty:hidden">
          <SharedBotVoicePanel voice={voice} />
        </InputGroupAddon>
        <div className="flex items-end gap-1">
          <InputGroupTextarea
            autoFocus
            rows={1}
            value={text}
            aria-label={`Message ${botName}`}
            placeholder={`Message ${botName}`}
            className="field-sizing-content max-h-48 min-h-8 px-2 py-1.5 text-body"
            data-testid="shared-bot-input"
            onChange={(event) => setDraft(draft, event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              press();
            }}
          />
          <InputGroupAddon align="inline-end" className="shrink-0 gap-0.5 p-0 pb-0.5">
            <SharedBotVoiceButton voice={voice} />
            <StopShortcut stop={run} />
            {busy ? (
              <StopButton stop={run} testId="shared-bot-stop" />
            ) : (
              <SendButton ready={!blocked} testId="shared-bot-send" />
            )}
          </InputGroupAddon>
        </div>
      </InputGroup>
      <span role="status" className="sr-only">
        {busy ? `${botName} is replying…` : sending ? 'Sending…' : ''}
      </span>
      {error && (
        <Alert variant="fail" data-testid="shared-bot-send-error">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
    </form>
  );
}
