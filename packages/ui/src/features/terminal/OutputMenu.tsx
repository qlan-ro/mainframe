import type { Terminal } from '@xterm/xterm';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { TabMenu } from '@/features/workspace-tab/FileMenu';
import { useSessionFromOutput } from './terminal-comment';

interface OutputMenuProps {
  source: string;
  terminal: () => Terminal | undefined;
}

/** The … of a terminal and of a launch's output. */
export function OutputMenu(props: OutputMenuProps) {
  return (
    <TabMenu testId="output-menu">
      <Rows {...props} />
    </TabMenu>
  );
}

/** Drawn when the menu opens, so it knows what is selected then. */
function Rows({ source, terminal }: OutputMenuProps) {
  const { start, off } = useSessionFromOutput(source);
  const selected = terminal()?.getSelection() ?? '';
  return (
    <>
      <DropdownMenuItem
        data-testid="output-new-session"
        disabledReason={selected.trim() ? off : 'Select some output first'}
        onSelect={() => start(selected)}
      >
        New session from the selection
      </DropdownMenuItem>
      <DropdownMenuItem data-testid="output-scroll-end" onSelect={() => terminal()?.scrollToBottom()}>
        Scroll to the end
      </DropdownMenuItem>
    </>
  );
}
