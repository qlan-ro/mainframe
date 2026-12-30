import { useCallback, useEffect, useState } from 'react';
import { keepWorktreeContents, readWorktreeContents } from '@/lib/api/worktree-setup';
import { errorMessage } from '@/lib/error-message';
import { mfToast } from '@/lib/toast';
import { contentsHere } from '@/features/sessions/new-thread/draft-place';
import {
  getDraftConfig,
  patchDraftConfig,
  useDraftConfig,
  type DraftCfg,
} from '@/features/sessions/runtime/draft-config';

export type WorktreeContentsDraft = NonNullable<DraftCfg['worktreeContents']>;

interface Place {
  port: number;
  projectId: string;
  folder?: string;
  localId: string;
}

/**
 * What the draft's new worktree gets. The draft holds what the form shows, so what is sent is what was seen; the
 * project keeps what is changed here.
 */
export function useWorktreeContents({ port, projectId, folder, localId }: Place) {
  const draft = useDraftConfig(localId)?.worktreeContents;
  const place = JSON.stringify([port, projectId, folder]);
  const [read, setRead] = useState<{ place: string; files: string[]; lockFile: string | null }>();
  const offered = read?.place === place ? read : undefined;

  useEffect(() => {
    let gone = false;
    readWorktreeContents(port, projectId, folder).then(
      ({ files, commands, lockFile }) => {
        if (gone) return;
        setRead({ place, files: files.map((file) => file.path), lockFile });
        const now = getDraftConfig(localId);
        // Picked earlier in this session, and perhaps not kept for the project.
        if (now && contentsHere(now)) return;
        const copied = files.filter((file) => file.copied).map((file) => file.path);
        patchDraftConfig(localId, {
          worktreeContents: { projectId, folder, files: copied, commands, copy: true, run: true },
        });
      },
      (error: unknown) => console.warn('[composer] what new worktrees get was not read', error),
    );
    return () => {
      gone = true;
    };
  }, [place, port, projectId, folder, localId]);

  const change = useCallback(
    (part: Partial<WorktreeContentsDraft>) => {
      const now = getDraftConfig(localId)?.worktreeContents;
      if (now) patchDraftConfig(localId, { worktreeContents: { ...now, ...part } });
    },
    [localId],
  );

  const keep = async (kept: { copyFiles?: string[]; commands?: string }) => {
    try {
      await keepWorktreeContents(port, projectId, folder, kept);
    } catch (error) {
      console.warn('[composer] what new worktrees get was not kept', error);
      mfToast.error('Only this session gets the change', { description: errorMessage(error) });
    }
  };

  return {
    contents: offered && draft,
    offered,
    change,
    pickFiles: (files: string[]) => {
      change({ files, copy: files.length > 0 });
      void keep({ copyFiles: files });
    },
    typeCommands: (text: string) => {
      const commands = text.split('\n').flatMap((line) => line.trim() || []);
      change({ commands, run: commands.length > 0 });
    },
    keepCommands: (commands: string) => void keep({ commands }),
  };
}
