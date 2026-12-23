import type { TranscriptFragment } from './live-wire';

/** What the person said and no message took yet. Each fragment leaves exactly once. */
export class TranscriptLog {
  private fragments: TranscriptFragment[] = [];
  private readonly seen = new Set<string>();

  add(fragment: TranscriptFragment): void {
    if (fragment.id !== undefined) {
      if (this.seen.has(fragment.id)) return;
      this.seen.add(fragment.id);
    }
    this.fragments.push(fragment);
  }

  /**
   * The words that began by `offsetMs` on the session's timeline. A fragment that arrives after its own
   * request was sent is still here for the next one.
   */
  takeUntil(offsetMs: number): string {
    const taken = this.fragments.filter(({ startMs }) => startMs <= offsetMs);
    this.fragments = this.fragments.filter(({ startMs }) => startMs > offsetMs);
    return (
      taken
        .map(({ text }) => text)
        .join('')
        .replace(/\s+/g, ' ')
        // A mark comes as a fragment of its own: after a stray space, or once its sentence was sent.
        .replace(/\s+(?=[.,;:!?…])/g, '')
        .replace(/^[\s.,;:!?…]+/, '')
        .trim()
    );
  }

  takeAll(): string {
    return this.takeUntil(Infinity);
  }
}
