import type { ReactNode } from 'react';
import { StateRow } from '@/features/shared/StateRow';
import type { AdapterInfo } from '@qlan-ro/mainframe-types';
import { InstallRow } from '@/features/provider-setup/InstallRow';
import type { useLocalSetup } from '@/features/provider-setup/use-local-setup';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { ProviderCliManualCommand } from './ProviderCliManualCommand';

const commands: Record<string, string> = {
  claude: 'npm install -g @anthropic-ai/claude-code@latest',
  codex: 'npm install -g @openai/codex@latest',
};

type Setup = ReturnType<typeof useLocalSetup>;

function Problem({ children }: { children: ReactNode }) {
  return <div className="my-2 flex flex-col gap-2.5 rounded-lg border p-3 text-body">{children}</div>;
}

function LocalRepair({ adapter, local }: { adapter: AdapterInfo; local: Setup }) {
  const { setup, rows, failed, reload, update } = local;
  const row = rows.find((item) => item.provider === adapter.id);
  if (!failed && row?.installed && row.account === 'signed-in' && row.run?.state !== 'running') return null;
  if (!failed && !setup) return <StateRow state="loading" message={`Loading ${adapter.name}…`} />;
  if (failed || !row || !setup)
    return (
      <StateRow
        state="failed"
        message={`Couldn’t check ${adapter.name}`}
        reason="Mainframe didn’t answer"
        onRetry={reload}
        testId={'settings-' + adapter.id + '-check-setup'}
      />
    );
  return (
    <Problem>
      <InstallRow checkAgain={reload} row={row} api={setup.api} canRun={setup.canRun} update={update} />
      {!row.installed && row.installCommand && (
        <ProviderCliManualCommand
          adapterId={adapter.id}
          lead="Or run this in a terminal:"
          command={row.installCommand}
        />
      )}
    </Problem>
  );
}

interface RepairProps {
  adapter: AdapterInfo;
  /** The program the user chose, when it is not the one on PATH. */
  path?: string;
  reset: () => void;
  choose: () => void;
  local?: Setup;
}

function BrokenPath({ adapter, path, reset, choose }: RepairProps) {
  return (
    <Problem>
      <div>
        <p>This program doesn’t run, so {adapter.name} sessions can’t start.</p>
        {path && <FadeLabel className="font-mono text-meta text-muted-foreground">{path}</FadeLabel>}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button data-testid={'settings-' + adapter.id + '-use-path'} onClick={reset}>
          Use the one on PATH
        </Button>
        <Button data-testid={'settings-' + adapter.id + '-choose-program'} variant="ghost" onClick={choose}>
          Choose another…
        </Button>
      </div>
    </Problem>
  );
}

export function ProgramRepair(props: RepairProps) {
  const { adapter, local } = props;
  if (adapter.installed === false && adapter.executableSource === 'config') return <BrokenPath {...props} />;
  const command = commands[adapter.id];
  if (local && command && getActiveDaemon().kind === 'local') return <LocalRepair adapter={adapter} local={local} />;
  if (adapter.installed !== false) return null;
  return (
    <Problem>
      {command ? (
        <ProviderCliManualCommand
          adapterId={adapter.id}
          lead={'To install ' + adapter.name + ', run this on the worker, then sign in there.'}
          command={command}
        />
      ) : (
        <p>Install {adapter.name} and sign in on this worker, then choose its program below.</p>
      )}
    </Problem>
  );
}
