/** Counts who still uses each picked folder's connection, and says when nobody does. */
export class FolderHolds {
  private readonly counts = new Map<string, number>();

  has(key: string): boolean {
    return this.counts.has(key);
  }

  hold(key: string, onUnheld: () => void): () => void {
    this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      const left = this.counts.get(key)! - 1;
      if (left > 0) this.counts.set(key, left);
      else this.counts.delete(key);
      // The next tab of the same folder takes its hold right after this one lets go.
      setTimeout(() => !this.has(key) && onUnheld(), 0);
    };
  }
}
