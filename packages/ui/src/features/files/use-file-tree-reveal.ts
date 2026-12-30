import { useEffect, useState } from 'react';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { useFilesStore, type FileTreeListings, type VerifiedFileReveal } from '@/store/files';

function isCurrent(reveal: VerifiedFileReveal): boolean {
  return useActiveBasesStore.getState().tree === reveal.tree && getActiveDaemon().id === reveal.tree.daemonId;
}

/** The file the tree unfolds to. A new object unfolds to it again. */
export interface Reveal {
  path: string;
  /** Somebody asked for it, so the tree comes to the front. Otherwise it follows the open file. */
  asked: boolean;
}

interface Place {
  port: number;
  projectId: string;
  chatId?: string;
  draftFolder: string | undefined;
}

export function useFileTreeReveal(
  { port, projectId, chatId, draftFolder }: Place,
  openPath: string | null,
  mergeListings: (listings: FileTreeListings) => void,
) {
  const revealTarget = useFilesStore((s) => s.revealTarget);
  const verifiedReveal = useFilesStore((s) => s.verifiedReveal);
  const [reveal, setReveal] = useState<Reveal | null>(() => (openPath ? { path: openPath, asked: false } : null));
  const [followed, setFollowed] = useState(openPath);
  if (followed !== openPath) {
    setFollowed(openPath);
    if (openPath) setReveal({ path: openPath, asked: false });
  }

  useEffect(() => {
    if (revealTarget === null) return;
    setReveal({ path: revealTarget, asked: true });
    useFilesStore.getState().consumeRevealTarget();
  }, [revealTarget]);

  useEffect(() => {
    if (!verifiedReveal) return;
    const { tree } = verifiedReveal;
    if (!isCurrent(verifiedReveal) || tree.port !== port || tree.projectId !== projectId) return;
    if (tree.chatId !== chatId || tree.draftFolder !== draftFolder) return;
    useFilesStore.setState({ verifiedReveal: null });
    mergeListings(verifiedReveal.listings);
    setReveal({ path: verifiedReveal.path, asked: true });
  }, [verifiedReveal, port, projectId, chatId, draftFolder, mergeListings]);

  return { reveal, clearReveal: () => setReveal(null) };
}
