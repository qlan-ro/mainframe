import type { Chat } from '@qlan-ro/mainframe-types';
import { useProjectsStore } from '../../store/projects';
import { Text } from '../ui/text';
import { worktreeLabel } from '../../lib/worktree-label';

type Props = { chat: Chat | undefined; session?: { project: string; worker: string } };
export function ChatWorktreeLine({ chat, session }: Props) {
  const project = useProjectsStore((s) => s.projects.find((p) => p.id === chat?.projectId)?.name);
  const name = session?.project ?? project;
  const label = [name, worktreeLabel(chat) ?? (name ? chat?.branchName : null), session?.worker]
    .filter(Boolean)
    .join(' · ');
  if (!label) return null;
  return (
    <Text
      testID="chat-header-worktree"
      accessibilityLabel={label}
      numberOfLines={session ? 2 : 1}
      className="text-center text-mv-12 text-mv-text-3"
    >
      {label}
    </Text>
  );
}
