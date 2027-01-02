import { useRef, useState } from 'react';
import { Alert } from 'react-native';
import { ApiRequestError } from '../../../lib/api';
import { formatQuotedMessage } from '../../../lib/message-text';
import { expandReferences } from '../../../lib/session-reference';
import { UnconfirmedSend } from '../../../lib/unconfirmed-send';
import { failSend, finishSend, isDraftSending, startSend } from '../../../store/composer-drafts';
import type { SelectedImage } from '../Composer';
import type { useComposerDraft } from './useComposerDraft';
import { MAX_IMAGES } from './useComposerImages';

interface Options {
  draftKey: string;
  edit: ReturnType<typeof useComposerDraft>;
  onSend: (text: string, images: SelectedImage[], steer?: boolean) => void | Promise<void>;
}

const say = (error: unknown, failed: string) =>
  Alert.alert(
    error instanceof UnconfirmedSend ? 'Not confirmed' : failed,
    error instanceof Error ? error.message : 'Try again.',
  );

function useSaveEdit({ edit, onSend }: Pick<Options, 'edit' | 'onSend'>) {
  const savingEdit = useRef(false);
  const [saving, setSaving] = useState(false);
  const save = async (content: string) => {
    const mark = edit.mark();
    savingEdit.current = true;
    setSaving(true);
    try {
      await onSend(content, edit.images);
      if (mark.isUntouched()) edit.endEdit();
    } catch (error) {
      const gone = error instanceof ApiRequestError && error.status === 409 && error.code === 'queued_message_gone';
      if (!gone) return say(error, 'Queued edit failed');
      if (!mark.isOpen()) return void Alert.alert('This message was already sent.');
      edit.endEdit(true);
      Alert.alert('This message was already sent. Your edit is still in the composer.');
    } finally {
      savingEdit.current = false;
      setSaving(false);
    }
  };
  return { save, saving, isSaving: () => savingEdit.current };
}

/** Sends what the composer holds: the draft, or the queued edit laid over it. */
export function useComposerSend({ draftKey, edit, onSend }: Options) {
  const { save, saving, isSaving } = useSaveEdit({ edit, onSend });
  const { text, images, quote, refs, isEditing } = edit;

  const sendDraft = async (content: string, steer?: boolean) => {
    startSend(draftKey, { text, images, quote, refs }, content);
    try {
      if (steer) await onSend(content, images, true);
      else await onSend(content, images);
      finishSend(draftKey);
    } catch (error) {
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
    const content = expandReferences(formatQuotedMessage(quote ?? null, text.trim()), refs);
    await (isEditing ? save(content) : sendDraft(content, steer));
  };
  return { send, saving };
}
