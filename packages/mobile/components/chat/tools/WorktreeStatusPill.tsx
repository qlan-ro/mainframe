import { Text } from '../../ui/text';
import { useColorScheme } from 'nativewind';
import { GitBranch } from 'lucide-react-native';
import { MV_LIGHT, MV_DARK } from '../../../theme/tokens';
import { Pill } from './Pill';
import type { ToolCallProps } from './shared';

interface Props extends ToolCallProps {
  toolName: 'EnterWorktree' | 'ExitWorktree';
}

function parseEnterResult(result: unknown): { worktreePath?: string; worktreeBranch?: string } {
  const text = typeof result === 'string' ? result : ((result as { content?: string } | undefined)?.content ?? '');
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

export function WorktreeStatusPill({ toolName, args, result, isError }: Props) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const isEnter = toolName === 'EnterWorktree';
  const pending = result === undefined;
  const errored = !pending && (!!isError || (typeof result === 'object' && (result as { isError?: boolean })?.isError));

  let labelLeft: string;
  let labelAccent: string | null = null;

  if (errored) {
    labelLeft = isEnter ? 'Failed to enter worktree' : 'Failed to exit worktree';
  } else if (pending) {
    labelLeft = isEnter ? 'Entering worktree…' : 'Exiting worktree…';
  } else if (isEnter) {
    const { worktreeBranch, worktreePath } = parseEnterResult(result);
    const name = String(args.name ?? worktreeBranch ?? worktreePath ?? '');
    labelLeft = 'Entered worktree:';
    labelAccent = name;
  } else {
    const action = String(args.action ?? 'keep');
    labelLeft = action === 'remove' ? 'Removed worktree' : 'Exited worktree (kept)';
  }

  return (
    <Pill variant={errored ? 'error' : 'default'}>
      <GitBranch size={12} color={t.text3} />
      <Text style={{ color: t.text2, fontSize: 12.5, fontWeight: '500', flexShrink: 1 }}>
        {labelLeft}
        {labelAccent ? <Text style={{ color: t.accent }}> {labelAccent}</Text> : null}
      </Text>
    </Pill>
  );
}
