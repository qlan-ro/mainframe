import type { AdapterInfo } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { ProviderCliManualCommand } from './ProviderCliManualCommand';

const commands: Record<string, string> = {
  claude: 'npm install -g @anthropic-ai/claude-code@latest',
  codex: 'npm install -g @openai/codex@latest',
};

export function ProgramRepair({ adapter, reset }: { adapter: AdapterInfo; reset: () => void }) {
  if (adapter.installed !== false) return null;
  if (adapter.executableSource === 'config')
    return (
      <Button className="self-start" variant="outline" onClick={reset}>
        Use the program on PATH
      </Button>
    );
  const command = commands[adapter.id];
  return command ? (
    <ProviderCliManualCommand
      adapterId={adapter.id}
      lead={'To install ' + adapter.name + ', run this on the worker, then sign in there.'}
      command={command}
    />
  ) : (
    <p className="text-meta text-muted-foreground">
      Install {adapter.name} on this worker, then choose its program below.
    </p>
  );
}
