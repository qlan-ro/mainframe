import { useEffect, useRef, type RefObject } from 'react';
import { useAui } from '@assistant-ui/react';
import { focusVisibleComposer } from '@/features/chat/composer/focus-composer';
import type { LexicalComposerBridge } from '@/features/chat/composer/lexical/lexical-bridge';
import { readLiveComposerState } from '@/features/chat/composer/read-live-composer-state';
import { keyToken } from '../key-token';
import { useCredentialRequests, wasApplied } from '../requests';
import { holdKey, letGoOfKey, useHeldKeys } from './held-keys';

interface Field {
  textarea: RefObject<HTMLTextAreaElement | null>;
  bridge: LexicalComposerBridge | null;
}

/** Puts `words` where the caret is, or was when the keyboard left the field. */
function useInsert({ textarea, bridge }: Field) {
  const { composer } = useAui();
  return (words: string) => {
    const field = composer.__internal_getRuntime?.() ?? composer;
    const { text } = readLiveComposerState(field);
    const from = bridge ? (bridge.caret() ?? text.length) : (textarea.current?.selectionStart ?? text.length);
    const to = bridge ? from : (textarea.current?.selectionEnd ?? from);
    field.setText(text.slice(0, from) + words + text.slice(to));
    const caret = from + words.length;
    requestAnimationFrame(() => {
      if (bridge) bridge.placeCaret(caret);
      else textarea.current?.setSelectionRange(caret, caret);
      focusVisibleComposer();
    });
  };
}

/** What became of a key that was pasted into this message and held back. */
export function usePastedKey(threadId: string | undefined, field: Field) {
  const held = useHeldKeys((s) => (threadId === undefined ? undefined : s.byThread[threadId]));
  const insert = useInsert(field);
  const latest = useRef(insert);
  latest.current = insert;
  const asked = useCredentialRequests(({ items }) => items.find(({ request }) => request.id === held?.requestId));
  useEffect(() => {
    if (!threadId || !held || !asked || asked.state === 'waiting') return;
    let current = true;
    const saved = asked.request.credential?.name ?? '';
    void wasApplied(asked)
      .catch(() => false)
      .then((applied) => {
        if (!current) return;
        if (!applied) return holdKey(threadId, { text: held.text });
        letGoOfKey(threadId);
        latest.current(`${keyToken(saved)} `);
      });
    return () => {
      current = false;
    };
  }, [threadId, held, asked]);
  if (!threadId || !held) return null;
  return {
    requestId: held.requestId,
    asked: (requestId: string) => holdKey(threadId, { ...held, requestId }),
    letGo: () => letGoOfKey(threadId),
    pasteAnyway: (attach: (text: string) => boolean) => {
      letGoOfKey(threadId);
      if (!attach(held.text)) insert(held.text);
    },
  };
}

export type PastedKey = NonNullable<ReturnType<typeof usePastedKey>>;
