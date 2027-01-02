import { Eraser } from 'lucide-react';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { TabTool } from '@/features/workspace-tab/TabButtons';
import { TabFrame } from '@/features/workspace-tab/TabFrame';
import { activeLaunchScope } from '@/lib/launch-scope';
import type { RunTab } from '@/store/run-pane';
import { OutputMenu } from './OutputMenu';
import { getCachedTerminal } from './terminal-cache-lifecycle';
import { useTerminalComment } from './terminal-comment';
import { TerminalInstance } from './TerminalInstance';

const HOME = '~';

export function TerminalTab({ tab, visible }: { tab: RunTab; visible: boolean }) {
  const { branchName, projectId, worktreePath, projectPath } = useActiveIdentity();
  const isHere = (tab.scopeKey ?? null) === activeLaunchScope(projectId, worktreePath, projectPath);
  const comment = useTerminalComment(tab.title);
  const terminal = () => getCachedTerminal(tab.id)?.term;
  return (
    <div className="absolute inset-0 flex" style={{ visibility: visible ? 'visible' : 'hidden' }}>
      <TabFrame
        tools={
          <TabTool
            worded
            icon={Eraser}
            label="Clear"
            testId="terminal-clear"
            onClick={() => {
              terminal()?.clear();
              terminal()?.focus();
            }}
          />
        }
        comment={comment}
        menu={<OutputMenu source={tab.title} terminal={terminal} />}
        facts={[tab.folder, tab.folder !== HOME && isHere && branchName]}
      >
        <TerminalInstance terminalId={tab.id} visible={visible} source={tab.title} />
      </TabFrame>
    </div>
  );
}
