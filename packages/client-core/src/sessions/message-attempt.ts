/** The text a person is about to send, and the last try at sending it. */
export type MessageDraft = { text: string; attempt?: { requestId: string; text: string } };

/** The draft with its attempt. The same text keeps its request ID, so a retry can't be answered twice. */
export function attempt(draft: MessageDraft | undefined, newId: () => string) {
  const { text, attempt: last } = draft ?? { text: '' };
  return { text, attempt: last?.text === text ? last : { requestId: newId(), text } };
}

/** What is left once `sent` arrived: whatever the person typed in the meantime, or nothing. */
export function clear(draft: MessageDraft | undefined, sent: string): MessageDraft | undefined {
  return draft && draft.text !== sent ? { text: draft.text } : undefined;
}
