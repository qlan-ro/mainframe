import { TerminalIcon } from 'lucide-react';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { useWorkingFolder } from '../tools/chat-file-bases';
import { CodeAction } from '../tools/bodies/code-frame';
import { shellCommand } from './shell-command';

/** Types a command from the chat into a new terminal in the chat's folder, and leaves Enter to the person. */
export function PutInTerminal({ code, language }: { code: string; language?: string }) {
  const folder = useWorkingFolder();
  const command = shellCommand(code, language);
  // Terminals run on this computer, which doesn't have a remote worker's folder.
  if (!command || !folder || getActiveDaemon().kind === 'remote') return null;
  return (
    <CodeAction
      label="Put in terminal"
      testId="chat-code-terminal"
      desktopOnly
      onClick={() => emitSurfaceIntent({ type: 'new-terminal', folder, command })}
    >
      <TerminalIcon />
    </CodeAction>
  );
}
