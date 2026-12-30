import { useContext, useEffect, useRef, useState, type FC } from 'react';
import { ActionBarPrimitive } from '@assistant-ui/react';
import { useIsMessageRunning, useMessageId, useMessageSelector } from '../view-model/message-data';
import {
  TriangleAlert,
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  MoreHorizontalIcon,
  QuoteIcon,
  Volume2Icon,
} from 'lucide-react';
import { downloadMarkdown } from './transcript-markdown';
import { errorMessage } from '@/lib/error-message';
import { mfToast } from '@/lib/toast';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu';
import { quoteSource } from '../thread/quote-source';
import { useRememberCopy } from '../thread/use-remember-copy';
import { useQuoteMessage } from './use-quote-message';
import { useTurnSelector } from './turn/turn-context';
import { ReadAloudAction } from '@/features/voice/ReadAloudAction';
import { useReplyText } from './use-reply-text';
import { ActionIconButton } from './action-icon-button';
import { AssistantForkAction } from './AssistantForkAction';
import { TurnBookmarkButton, TurnBookmarkMenuItem, useTurnBookmarkAction } from './TurnBookmarkAction';

import { NativeMessageActions } from './native-message-actions';
import { NativeMessageActionButton } from './NativeMessageActionButton';
import { plainReply } from './plain-reply';

// ── Copy button — shows check icon while in copied state ─────────────────────

const COPIED_MS = 3000;

/** Copies the whole reply, which the primitive can't: it knows one message. */
const CopyButton: FC<{ nativeCopy?: () => void }> = ({ nativeCopy }) => {
  const replyText = useReplyText();
  const remember = useRememberCopy();
  const id = useMessageId();
  const [status, setStatus] = useState('');
  const copied = status === 'Copied';
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    try {
      const text = replyText();
      await navigator.clipboard.writeText(text);
      remember(text, id, true);
      setStatus('Copied');
    } catch {
      setStatus('Copy failed');
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setStatus(''), COPIED_MS);
  };
  const hasText = useMessageSelector((message) =>
    message.content.some((part) => part.type === 'text' && part.text.length > 0),
  );
  return (
    <span className="relative inline-flex">
      <ActionIconButton
        tooltip={status || 'Copy'}
        held={!!status}
        className={status && 'bg-muted'}
        aria-label="Copy message"
        data-testid="chat-message-copy"
        data-copied={status ? String(copied) : undefined}
        disabledReason={hasText ? undefined : 'There is no text to copy'}
        onClick={nativeCopy ?? copy}
      >
        {copied ? (
          <CheckIcon className="text-success" />
        ) : status ? (
          <TriangleAlert className="text-fail" />
        ) : (
          <CopyIcon />
        )}
      </ActionIconButton>
      <span role="status" className="sr-only">
        {status}
      </span>
    </span>
  );
};

// ── More overflow ────────────────────────────────────────────────────────────

function QuoteItem() {
  const quote = useQuoteMessage();
  const content = useMessageSelector((message) => message.content);
  const role = useMessageSelector((message) => message.role);
  const createdAt = useMessageSelector((message) => message.createdAt as Date | undefined);
  const replyText = useReplyText();
  const hasText = content.some((part) => part.type === 'text' && part.text.trim());
  return (
    <DropdownMenuItem
      data-testid="chat-message-quote"
      disabledReason={hasText ? undefined : 'This message has no text'}
      onSelect={() => quote(replyText(), quoteSource({ role, createdAt }), role === 'assistant')}
    >
      <QuoteIcon className="shrink-0" />
      Quote in reply
    </DropdownMenuItem>
  );
}

const exportReply = (text: string) =>
  downloadMarkdown(text, 'message').catch((error: unknown) => {
    console.warn('[MessageActionBar] export failed', error);
    mfToast.error('Couldn’t export the message', { description: errorMessage(error) });
  });

const MoreMenu: FC<{ user: boolean; bookmark: ReturnType<typeof useTurnBookmarkAction> }> = ({ user, bookmark }) => {
  const replyText = useReplyText();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <ActionIconButton
          tooltip="More"
          aria-label="More actions"
          data-testid="chat-message-more"
          className="data-[state=open]:bg-muted data-[state=open]:text-foreground"
        >
          <MoreHorizontalIcon />
        </ActionIconButton>
      </DropdownMenuTrigger>

      <DropdownMenuContent side="bottom" align={user ? 'end' : 'start'} className="w-max">
        <QuoteItem />
        {!user && <ReadAloudAction menu />}
        {bookmark && !bookmark.pressed && <TurnBookmarkMenuItem action={bookmark} />}
        {!user && (
          <ActionBarPrimitive.ExportMarkdown asChild onExport={() => exportReply(replyText())}>
            <DropdownMenuItem data-testid="chat-message-export">
              <DownloadIcon className="shrink-0" />
              Export as Markdown
            </DropdownMenuItem>
          </ActionBarPrimitive.ExportMarkdown>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

// ── Root export ──────────────────────────────────────────────────────────────

export const MessageActionBar: FC<{ user?: boolean }> = ({ user = false }) => {
  const nativeActions = useContext(NativeMessageActions);
  const replyText = useReplyText();
  const running = useIsMessageRunning(!user);
  const id = useMessageId();
  // A turn that waits on a request has not ended, though the thread reports itself idle.
  const going = useTurnSelector(({ model }) => {
    const key = model.slices.get(id)?.turnKey;
    return key !== undefined && model.turns.get(key)?.running === true;
  }, false);
  const bookmark = useTurnBookmarkAction();
  if (running || (!user && going)) return null;
  if (nativeActions) {
    const send = (action: 'copy' | 'read') => {
      const markdown = replyText();
      if (markdown.trim()) nativeActions({ action, text: plainReply(markdown), markdown });
    };
    return (
      <>
        <CopyButton nativeCopy={() => send('copy')} />
        {typeof window.speechSynthesis?.speak === 'function' && typeof SpeechSynthesisUtterance === 'function' ? (
          <ReadAloudAction touch />
        ) : (
          <ActionIconButton
            tooltip="Read aloud"
            aria-label="Read aloud"
            data-testid="chat-message-read"
            onClick={() => send('read')}
          >
            <Volume2Icon />
          </ActionIconButton>
        )}
        {!user && <AssistantForkAction />}
        <NativeMessageActionButton show={nativeActions} bookmark={bookmark} />
      </>
    );
  }
  return (
    <ActionBarPrimitive.Root autohide="never" className="flex items-center gap-0.5 text-muted-foreground">
      <CopyButton />
      {!user && <ReadAloudAction />}
      {!user && <AssistantForkAction />}
      {bookmark?.pressed && <TurnBookmarkButton action={bookmark} />}
      <MoreMenu user={user} bookmark={bookmark} />
    </ActionBarPrimitive.Root>
  );
};
