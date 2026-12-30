import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { useAui } from '@assistant-ui/react';
import { FadeLabel } from '@/components/ui/fade-label';
import { useShortcutAction } from '@/features/shortcuts/action-store';
import { asideIn, bringAside, setAside } from '../../outbox/aside';
import { change } from '../../outbox/outbox';
import { useShownRecords } from '../../outbox/use-bring-back';
import { useChatExtrasSelector } from '../../runtime/chat-extras';
import type { LexicalComposerBridge } from '../lexical/lexical-bridge';
import { readLiveComposerState } from '../read-live-composer-state';
import { textOf } from './UnsentNotices';

interface Field {
  textarea: RefObject<HTMLTextAreaElement | null>;
  bridge: LexicalComposerBridge | null;
}

/** Once the text is in the field again, the caret goes where it was in it. */
function useCaretBack({ textarea, bridge }: Field) {
  const { composer } = useAui();
  const back = useShownRecords().find((r) => r.state === 'placed' && !r.aside && r.caretFromEnd !== undefined);
  useEffect(() => {
    if (!back) return;
    const { text } = readLiveComposerState(composer.__internal_getRuntime?.() ?? composer);
    const caret = Math.max(0, text.length - back.caretFromEnd!);
    if (bridge) bridge.placeCaret(caret);
    else textarea.current?.setSelectionRange(caret, caret);
    change(back.id, ['placed'], () => ({ caretFromEnd: undefined }));
  }, [back, bridge, composer, textarea]);
}

/** ⌘S from inside this message box: aside, or back when something is aside already. */
export function useSetAside(card: RefObject<HTMLElement | null>, field: Field): () => void {
  useCaretBack(field);
  const chat = useChatExtrasSelector((extras) => extras?.state.chatId);
  const toggle = () => {
    if (chat && !bringAside(chat))
      setAside(chat, field.bridge ? field.bridge.caret() : field.textarea.current?.selectionEnd);
  };
  const latest = useRef(card);
  latest.current = card;
  const inside = useCallback(() => !!latest.current.current?.contains(document.activeElement), []);
  useShortcutAction('chat.set-aside', toggle, inside);
  return toggle;
}

export function SetAsideRow() {
  const aside = asideIn(useShownRecords());
  if (!aside) return null;
  const files = aside.message?.attachments?.length ?? aside.lost?.length ?? 0;
  return (
    <button
      type="button"
      data-testid="composer-set-aside"
      aria-label="Bring back the message you set aside"
      onClick={() => bringAside(aside.chat)}
      className="mb-2 flex min-h-8 w-full min-w-0 items-center gap-2 rounded-md bg-queue-well px-2.5 text-start text-body hover:bg-sidebar-accent focus-visible:focus-line-inset"
    >
      <span className="shrink-0 text-meta font-semibold text-muted-foreground">Set aside</span>
      <span className="min-w-0 flex-1">
        <FadeLabel>{aside.draft?.text.trim() || textOf(aside)}</FadeLabel>
      </span>
      {files > 0 && (
        <span className="shrink-0 text-xs text-muted-foreground">{files === 1 ? '1 file' : `${files} files`}</span>
      )}
    </button>
  );
}
