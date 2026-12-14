import { useCallback, useMemo, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { copyQueuedDraft, type QueuedDraft } from './queued-draft';

type Slot = { id: number; draft?: QueuedDraft };

const join = (...parts: string[]) => parts.filter(Boolean).join('\n\n');

/**
 * Copies picked from the queue, in the order the user picked them. A copy lands once its images load
 * and every copy picked before it has landed, and only while `held` is false: an ordinary send is out
 * and the composer keeps its draft until the send settles.
 */
export function useCopiedDrafts(chatId: string, held: boolean) {
  const [slots, setSlots] = useState<Slot[]>([]);
  const next = useRef(0);

  const copy = useCallback(
    (text: string, attachmentIds: string[], onLoaded: () => void) => {
      const id = ++next.current;
      setSlots((current) => [...current, { id }]);
      void copyQueuedDraft(chatId, text, attachmentIds).then((draft) => {
        setSlots((current) => current.map((slot) => (slot.id === id ? { id, draft } : slot)));
        onLoaded();
        if (draft.failed.length) Alert.alert('Some attachments could not be copied');
      });
    },
    [chatId],
  );

  const ready = useMemo(() => {
    const end = slots.findIndex((slot) => !slot.draft);
    return slots.slice(0, end < 0 ? slots.length : end) as Required<Slot>[];
  }, [slots]);

  const draft = useMemo<QueuedDraft | null>(
    () =>
      held || ready.length === 0
        ? null
        : { text: join(...ready.map((slot) => slot.draft.text)), images: ready.flatMap((slot) => slot.draft.images) },
    [held, ready],
  );

  const consumed = useCallback(() => {
    const landed = new Set(ready.map((slot) => slot.id));
    setSlots((current) => current.filter((slot) => !landed.has(slot.id)));
  }, [ready]);

  return { copy, draft, consumed };
}
