/** Boxes that hold a note on something picked and not added yet. What is written in them must outlive them. */
const settles = new Set<() => void>();

export function holdPick(settle: () => void): () => void {
  settles.add(settle);
  return () => {
    if (settles.delete(settle)) settle();
  };
}

/** Before a worker switch or a restart reads the drafts: what is written goes into its message. */
export function settlePicks(): void {
  const open = [...settles];
  settles.clear();
  for (const settle of open) settle();
}
