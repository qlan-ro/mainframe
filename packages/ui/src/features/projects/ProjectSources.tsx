/** Loads what the sidebar needs for every listed project, scrolled into view or not. Draws nothing. */
import type { Project } from '@qlan-ro/mainframe-types';
import { SharedChatSource } from '../shared-bots';
import { useBotDirectory } from './bot-directory';

function Source({ id }: { id: string }) {
  useBotDirectory(id);
  return <SharedChatSource localId={id} />;
}

export function ProjectSources({ projects }: { projects: readonly Project[] }) {
  return projects.map((project) => <Source key={project.id} id={project.id} />);
}
