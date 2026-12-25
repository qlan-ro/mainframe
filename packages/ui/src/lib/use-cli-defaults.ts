import { useEffect, useState } from 'react';
import { folderScope } from '@qlan-ro/mainframe-client-core/api/git-types';
import type { CliDefaults } from '@qlan-ro/mainframe-types';
import { getCliDefaults } from './api/adapters';

interface Place {
  projectId?: string;
  chatId?: string;
  draftFolder: string | undefined;
  worktreePath?: string;
}

interface Answer {
  place: string;
  change: number;
  cli: CliDefaults | null;
}

/**
 * What a Codex chat runs at when it leaves its model or effort to the CLI; null while that is
 * unknown. A changed `refresh` re-reads it. Meanwhile the last effort stays, and the last model
 * only while no change of the chat's model `choice` came after its read, even one that returns.
 */
export function useCliDefaults(
  port: number | null,
  reads: boolean,
  { projectId, chatId, worktreePath, draftFolder }: Place,
  choice: string | null,
  refresh: string,
): CliDefaults | null {
  const place = JSON.stringify([port, projectId, chatId, worktreePath, draftFolder]);
  const [answer, setAnswer] = useState<Answer>();
  const [seen, setSeen] = useState({ choice, change: 0 });
  const change = seen.choice === choice ? seen.change : seen.change + 1;
  if (change !== seen.change) setSeen({ choice, change });
  if (!reads && answer) setAnswer(undefined);
  useEffect(() => {
    if (port == null || !reads) return;
    let active = true;
    getCliDefaults(port, 'codex', projectId, folderScope(chatId, draftFolder))
      .then((cli) => active && setAnswer({ place, change, cli }))
      .catch((error: unknown) => {
        console.warn('[model/useCliDefaults] read failed', error);
        if (active) setAnswer({ place, change, cli: null });
      });
    return () => {
      active = false;
    };
  }, [place, change, refresh, port, reads, projectId, chatId, draftFolder]);
  if (answer?.place !== place || !answer.cli) return null;
  return answer.change === change ? answer.cli : { model: null, effort: answer.cli.effort };
}
