const held = new Map<string, number>();

/** Keeps an empty new session and its setup while something off screen, such as voice, may still send its first message. */
export function holdDraft(id: string): () => void {
  held.set(id, (held.get(id) ?? 0) + 1);
  return () => {
    const left = (held.get(id) ?? 1) - 1;
    if (left > 0) held.set(id, left);
    else held.delete(id);
  };
}

export const isDraftHeld = (id: string): boolean => held.has(id);
