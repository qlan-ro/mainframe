/** The chat a `chat_launch` call returns, out of the first JSON object of its text. */
export function parseLaunchedChat(text: string): { id: string; title?: string } | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const { id, chatId, title } = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
    const chat = typeof chatId === 'string' ? chatId : id;
    return typeof chat === 'string' ? { id: chat, title: typeof title === 'string' ? title : undefined } : null;
  } catch {
    /* expected: a failed call's text is prose */
    return null;
  }
}
