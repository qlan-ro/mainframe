import { useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { ApiRequestError } from '../../../lib/api';
import { formatQuotedMessage } from '../../../lib/message-text';
import { UnconfirmedSend } from '../../../lib/unconfirmed-send';
import { failSend, finishSend, forgetSentKey, isDraftSending, startSend } from '../../../store/composer-drafts';
import { useComposerQuoteStore } from '../../../store/composer-quote';
import type { SelectedImage } from '../Composer';
import type { useComposerDraft } from './useComposerDraft';
import { MAX_IMAGES } from './useComposerImages';

interface Options {
  chatId: string;
  draftKey: string;
  edit: ReturnType<typeof useComposerDraft>;
  isEditing: boolean;
  onEndEdit?: () => void;
  /** The text as it goes out, with the sessions it names. */
  expand: (text: string) => string;
  /** Gives what drops the sessions named so far, once the message that names them is over. */
  markReferences: () => () => void;
  onSend: (text: string, images: SelectedImage[], steer?: boolean) => void | Promise<void>;
}

const quoteNow = () => useComposerQuoteStore.getState().quote;

/** A pending quote belongs to the transcript it was picked from. One that is picked makes a new message. */
function useDraftQuote(chatId: string, draftKey: string, isEditing: boolean) {
  const quote = useComposerQuoteStore((s) => s.quote);
  useEffect(() => {
    if (quote !== null && !isEditing) forgetSentKey(draftKey);
  }, [quote, isEditing, draftKey]);
  useEffect(() => () => useComposerQuoteStore.getState().clearQuote(), [chatId, draftKey]);
}

const say = (error: unknown, failed: string) =>
  Alert.alert(
    error instanceof UnconfirmedSend ? 'Not confirmed' : failed,
    error instanceof Error ? error.message : 'Try again.',
  );

function useSaveEdit({ edit, onEndEdit, onSend }: Pick<Options, 'edit' | 'onEndEdit' | 'onSend'>) {
  const savingEdit = useRef(false);
  const [saving, setSaving] = useState(false);
  const save = async (content: string) => {
    const mark = edit.mark();
    savingEdit.current = true;
    setSaving(true);
    try {
      await onSend(content, edit.images);
      if (!edit.isUntouched(mark)) return;
      onEndEdit?.();
      if (quoteNow() === mark.quote) useComposerQuoteStore.getState().clearQuote();
    } catch (error) {
      const gone = error instanceof ApiRequestError && error.status === 409 && error.code === 'queued_message_gone';
      if (!gone) return say(error, 'Queued edit failed');
      if (!edit.isOpen(mark)) return void Alert.alert('This message was already sent.');
      edit.keepEdit();
      onEndEdit?.();
      Alert.alert('This message was already sent. Your edit is still in the composer.');
    } finally {
      savingEdit.current = false;
      setSaving(false);
    }
  };
  return { save, saving, isSaving: () => savingEdit.current };
}

/** Sends what the composer holds: the draft, or the queued edit laid over it. */
export function useComposerSend(options: Options) {
  const { chatId, draftKey, edit, isEditing, onEndEdit, expand, markReferences, onSend } = options;
  useDraftQuote(chatId, draftKey, isEditing);
  const { save, saving, isSaving } = useSaveEdit({ edit, onEndEdit, onSend });
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => void (open.current = false);
  }, []);
  const { text, images } = edit;

  const sendDraft = async (content: string, steer?: boolean) => {
    const quote = quoteNow();
    const dropReferences = markReferences();
    const over = () => {
      dropReferences();
      if (open.current && quoteNow() === quote) useComposerQuoteStore.getState().clearQuote();
    };
    startSend(draftKey, { text, images }, content);
    try {
      if (steer) await onSend(content, images, true);
      else await onSend(content, images);
      finishSend(draftKey);
      over();
    } catch (error) {
      // The text that comes back holds the quote and the references.
      over();
      failSend(draftKey, error instanceof UnconfirmedSend);
      say(error, 'Send failed');
    }
  };

  const send = async (steer?: boolean) => {
    if (isSaving() || isDraftSending(draftKey)) return;
    if (!isEditing && images.length > MAX_IMAGES) {
      Alert.alert(`A message takes up to ${MAX_IMAGES} images`, 'Remove some, then send it again.');
      return;
    }
    const content = expand(formatQuotedMessage(quoteNow(), text.trim()));
    await (isEditing ? save(content) : sendDraft(content, steer));
  };
  return { send, saving };
}
