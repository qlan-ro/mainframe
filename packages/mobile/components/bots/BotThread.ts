import { createContext, useContext, useLayoutEffect, useState } from 'react';

export const BotThread = createContext<{ name: string; title: string; subtitle: string; draftKey: string } | null>(
  null,
);

export function useReplyPlaceholder() {
  const name = useContext(BotThread)?.name;
  return `Reply to ${name ?? 'Mainframe'}…`;
}

const drafts = new Map<string, string>();

export function useReplyText(editing: boolean) {
  const key = useContext(BotThread)?.draftKey;
  const [text, setText] = useState(() => (key ? (drafts.get(key) ?? '') : ''));
  useLayoutEffect(() => {
    if (!key || editing) return;
    if (text) drafts.set(key, text);
    else drafts.delete(key);
  }, [key, text, editing]);
  return [text, setText] as const;
}
