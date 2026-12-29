/** Boxes that hold a note on something picked and not added yet. What is written in them must outlive them. */
interface OpenPick {
  thread: string | undefined;
  /** Puts what is written into its message. False when there is nothing to put. `quiet`: the caller says so itself. */
  settle: (quiet: boolean) => boolean;
  close: () => void;
}
const picks = new Set<OpenPick>();

export function holdPick(pick: OpenPick): () => void {
  picks.add(pick);
  return () => {
    if (picks.delete(pick)) pick.settle(false);
  };
}

/** Before the drafts, or only that of `thread`, are read, sent or moved: what is written goes into its message. */
export function settlePicks(thread?: string): void {
  for (const pick of [...picks]) {
    if (thread !== undefined && pick.thread !== thread) continue;
    if (pick.settle(thread !== undefined)) pick.close();
  }
}
