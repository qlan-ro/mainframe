import { useEffect, useState } from 'react';
import type { CliDefaults } from '@qlan-ro/mainframe-types';
import { getCliDefaults } from './api/adapters';

interface Place {
  projectId?: string;
  chatId?: string;
  worktreePath?: string;
}

interface Answer {
  place: string;
  choice: string | null;
  cli: CliDefaults | null;
}

/**
 * What a Codex chat runs at when it leaves its model or effort to the CLI; null while that is
 * unknown. A changed `refresh` re-reads it. Meanwhile the last effort stays, and the last model
 * only while the chat's model `choice` is the one it was read for.
 */
export function useCliDefaults(
  port: number | null,
  reads: boolean,
  { projectId, chatId, worktreePath }: Place,
  choice: string | null,
  refresh: string,
): CliDefaults | null {
  const place = JSON.stringify([port, projectId, chatId, worktreePath]);
  const [answer, setAnswer] = useState<Answer>();
  if (!reads && answer) setAnswer(undefined);
  useEffect(() => {
    if (port == null || !reads) return;
    let active = true;
    getCliDefaults(port, 'codex', projectId, chatId)
      .then((cli) => active && setAnswer({ place, choice, cli }))
      .catch((error: unknown) => {
        console.warn('[model/useCliDefaults] read failed', error);
        if (active) setAnswer({ place, choice, cli: null });
      });
    return () => {
      active = false;
    };
  }, [place, choice, refresh, port, reads, projectId, chatId]);
  if (answer?.place !== place || !answer.cli) return null;
  return answer.choice === choice ? answer.cli : { model: null, effort: answer.cli.effort };
}
