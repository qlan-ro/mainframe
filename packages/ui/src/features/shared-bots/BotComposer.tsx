import { useState } from 'react';
import { SendIcon, UsersIcon } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { attemptId, clearDraft, setDraft, useDraft } from './drafts';
import { errorText } from '@qlan-ro/mainframe-client-core/api/shared-bot-types';

type Props = {
  draft: string;
  botName: string;
  audience: string;
  busy: boolean;
  send: (question: string, requestId: string) => Promise<void>;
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

export function BotComposer({ draft, botName, audience, busy, send }: Props) {
  const text = useDraft(draft);
  const { sending, error, submit } = useSubmit(draft, busy || !text.trim(), send);
  const blocked = sending || busy || !text.trim();
  return (
    <form
      className="grid gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void submit(text);
      }}
    >
      <p className="flex items-center gap-1.5 text-meta text-muted-foreground" data-testid="shared-bot-audience">
        <UsersIcon className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0">{audience} can read this conversation.</span>
      </p>
      <Textarea
        value={text}
        aria-label={`Message ${botName}`}
        placeholder={`Message ${botName}`}
        className="max-h-48 min-h-20 resize-none focus-visible:focus-line-inset"
        data-testid="shared-bot-input"
        onChange={(event) => setDraft(draft, event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          void submit(text);
        }}
      />
      {error && (
        <Alert variant="fail" data-testid="shared-bot-send-error">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <div className="flex items-center justify-between gap-2">
        <span className="text-meta text-muted-foreground">{busy ? `${botName} is replying…` : ''}</span>
        <Button type="submit" size="sm" disabled={blocked} data-testid="shared-bot-send">
          <SendIcon />
          {sending ? 'Sending…' : 'Send'}
        </Button>
      </div>
    </form>
  );
}
