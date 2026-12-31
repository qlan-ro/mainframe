/** Loads what the sidebar needs for every listed project, scrolled into view or not. Draws nothing. */
import { useState } from 'react';
import type { Project } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useAfterFirstPaint } from '@/lib/after-first-paint';
import { useWorkerSessions } from '../sessions/runtime/worker-sessions';
import { SharedChatSource } from '../shared-bots';
import { useBotDirectory } from './bot-directory';

function Source({ id, now }: { id: string; now: boolean }) {
  useBotDirectory(now ? id : undefined);
  return <SharedChatSource localId={id} />;
}

/** The projects with a bot chat when this worker was last seen, or undefined when that isn't known. */
function projectsWithBotChats(): ReadonlySet<string> | undefined {
  const last = useWorkerSessions.getState().workers[getActiveDaemon().id];
  return last && new Set(Object.values(last.bots).flatMap(({ chatId, projectId }) => (chatId ? projectId : [])));
}

/** A bot's chat reads as an ordinary session until its project's bots are in, so only the others wait. */
export function ProjectSources({ projects }: { projects: readonly Project[] }) {
  const painted = useAfterFirstPaint();
  const [first] = useState(projectsWithBotChats);
  return projects.map(({ id }) => <Source key={id} id={id} now={painted || !first || first.has(id)} />);
}
