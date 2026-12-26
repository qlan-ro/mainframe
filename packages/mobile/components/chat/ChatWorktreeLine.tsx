import type { Chat } from '@qlan-ro/mainframe-types';
import { useProjectsStore } from '../../store/projects';
import { Text } from '../ui/text';
import { worktreeLabel } from '../../lib/worktree-label';

export function ChatWorktreeLine({ chat }: { chat: Chat | undefined }) {
  const project = useProjectsStore((s) => s.projects.find((p) => p.id === chat?.projectId)?.name);
  const label = [project, worktreeLabel(chat) ?? (project ? chat?.branchName : null)].filter(Boolean).join(' · ');
  if (!label) return null;
  return (
    <Text
      testID="chat-header-worktree"
      accessibilityLabel={label}
      numberOfLines={1}
      className="text-mv-12 text-mv-text-3"
    >
      {label}
    </Text>
  );
}
