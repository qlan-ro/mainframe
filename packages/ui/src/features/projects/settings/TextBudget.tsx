import { utf8Bytes } from '@qlan-ro/mainframe-client-core';

/** Below this share of the limit there is nothing to say. */
const SHOW_FROM = 0.8;

export const fitsBudget = (text: string, limit: number) => utf8Bytes(text.trim()) <= limit;

/** How much of its limit a text uses, once that is worth knowing. The limit is in bytes, so it speaks of characters. */
export function TextBudget({ text, limit, testId }: { text: string; limit: number; testId: string }) {
  const trimmed = text.trim();
  const used = utf8Bytes(trimmed);
  if (used < limit * SHOW_FROM) return null;
  const over = Math.ceil(((used - limit) * trimmed.length) / used);
  return (
    <p
      role={over > 0 ? 'alert' : undefined}
      data-testid={testId}
      className={over > 0 ? 'text-xs text-fail' : 'text-xs text-muted-foreground'}
    >
      {over > 0
        ? `Too long to save. Remove about ${over.toLocaleString('en-US')} ${over === 1 ? 'character' : 'characters'}.`
        : `${Math.floor((used / limit) * 100)}% of the space is used.`}
    </p>
  );
}
