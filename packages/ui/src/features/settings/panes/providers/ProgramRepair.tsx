import type { AdapterInfo } from '@qlan-ro/mainframe-types';
import { InstallRow } from '@/features/provider-setup/InstallRow';
import type { useLocalSetup } from '@/features/provider-setup/use-local-setup';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { Button } from '@/components/ui/button';
import { ProviderCliManualCommand } from './ProviderCliManualCommand';

const commands: Record<string, string> = {
  claude: 'npm install -g @anthropic-ai/claude-code@latest',
  codex: 'npm install -g @openai/codex@latest',
};

type Setup = ReturnType<typeof useLocalSetup>;

function LocalRepair({ adapter, local }: { adapter: AdapterInfo; local: Setup }) {
  const { setup, rows, failed, reload, update } = local;
  const row = rows.find((item) => item.provider === adapter.id);
  if (!failed && row?.installed && row.account === 'signed-in' && row.run?.state !== 'running') return null;
  if (!failed && !setup)
    return (
      <p role="status" className="text-meta text-muted-foreground">
        Checking {adapter.name}…
      </p>
    );
  return (
    <div className="flex flex-col gap-2">
      {failed || !row || !setup ? (
        <>
          <p role="status" className="text-meta text-fail">
            Couldn’t check {adapter.name}.
          </p>
          <Button
            data-testid={'settings-' + adapter.id + '-check-setup'}
            className="self-start"
            size="xs"
            variant="ghost"
            onClick={reload}
          >
            Check again
          </Button>
        </>
      ) : (
        <>
          <InstallRow checkAgain={reload} row={row} api={setup.api} canRun={setup.canRun} update={update} />
          {!row.installed && row.installCommand && (
            <ProviderCliManualCommand
              adapterId={adapter.id}
              lead="Or run this in a terminal."
              command={row.installCommand}
            />
          )}
        </>
      )}
    </div>
  );
}

export function ProgramRepair({ adapter, reset, local }: { adapter: AdapterInfo; reset: () => void; local?: Setup }) {
  if (adapter.installed === false && adapter.executableSource === 'config')
    return (
      <Button
        data-testid={'settings-' + adapter.id + '-use-path'}
        className="self-start"
        variant="outline"
        onClick={reset}
      >
        Use the program on PATH
      </Button>
    );
  const command = commands[adapter.id];
  if (local && command && getActiveDaemon().kind === 'local') return <LocalRepair adapter={adapter} local={local} />;
  if (adapter.installed !== false) return null;
  return command ? (
    <ProviderCliManualCommand
      adapterId={adapter.id}
      lead={'To install ' + adapter.name + ', run this on the worker, then sign in there.'}
      command={command}
    />
  ) : (
    <p className="text-meta text-muted-foreground">
      Install {adapter.name} and sign in on this worker, then choose its program below.
    </p>
  );
}
