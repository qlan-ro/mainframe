import { useRef } from 'react';
import { Eraser, RefreshCw } from 'lucide-react';
import { OutputMenu } from '@/features/terminal/OutputMenu';
import { terminalIn, useTerminalComment } from '@/features/terminal/terminal-comment';
import { TabTool } from '@/features/workspace-tab/TabButtons';
import { TabFrame } from '@/features/workspace-tab/TabFrame';
import type { RunTab } from '@/store/run-pane';
import { useSandboxStore } from '@/store/sandbox';
import { LaunchOutput, type LaunchRef } from './LaunchOutput';
import { RunState } from './RunState';
import { useLaunchProcess } from './use-launch-process';

interface ConsoleTabProps extends LaunchRef, Pick<RunTab, 'command' | 'port'> {
  projectId?: string;
}

/** The output of a launch that is no web page. */
export function ConsoleTab({ command, port, projectId, ...launch }: ConsoleTabProps) {
  const { scopeKey, processName } = launch;
  const root = useRef<HTMLDivElement>(null);
  const clear = useSandboxStore((s) => s.clearLogsForProcess);
  const status = useSandboxStore((s) => s.processStatuses[scopeKey]?.[processName]);
  const { start, restart } = useLaunchProcess(processName, projectId);
  const comment = useTerminalComment(processName);
  return (
    <div ref={root} data-testid="run-console-pane" className="flex h-full min-h-0">
      <TabFrame
        tools={
          <>
            <TabTool
              worded
              icon={RefreshCw}
              label="Restart"
              testId="run-console-restart"
              disabledReason={status === 'starting' ? 'It is starting' : undefined}
              onClick={() => void (status === 'running' ? restart() : start())}
            />
            <TabTool
              worded
              icon={Eraser}
              label="Clear"
              testId="run-console-clear"
              onClick={() => clear(scopeKey, processName)}
            />
          </>
        }
        comment={comment}
        menu={<OutputMenu source={processName} terminal={() => terminalIn(root.current)?.term} />}
        facts={[command, port && `port ${port}`]}
        end={<RunState scopeKey={scopeKey} name={processName} />}
      >
        <LaunchOutput {...launch} />
      </TabFrame>
    </div>
  );
}
