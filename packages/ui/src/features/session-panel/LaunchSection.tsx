import { Spinner } from '@/components/ui/spinner';
import { useRef } from 'react';
import { Eye, Terminal } from 'lucide-react';
import { PlayIcon } from '@/components/ui/glyphs';
import { Hint } from '@/components/ui/hint';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { LAUNCH_ROW, LAUNCH_VALUE_AWAY, LaunchStop } from '@/features/run/LaunchStop';
import { useLaunchActions } from '@/features/run/use-launch-actions';
import {
  SET_UP_LAUNCH_ICON,
  SET_UP_LAUNCH_LABEL,
  useSetUpLaunchConfigs,
} from '@/features/run/use-set-up-launch-configs';
import type { LaunchConfigsState } from '@/features/run/use-launch-configs';
import { StateRow } from '@/features/shared/StateRow';
import { cn } from '@/lib/utils';
import { deriveLaunchRows, NO_PROJECT_LAUNCH_LABEL, type LaunchRow } from './launch-view';
import { PanelEmpty, PanelRow, PanelSection } from './PanelSection';
import { useFocusReturn } from './use-row-focus';

function LaunchValue({ row }: { row: LaunchRow }) {
  const { name, status, live } = row;
  if (live) {
    return (
      <span className={cn('flex items-center gap-1 text-live', LAUNCH_VALUE_AWAY)}>
        {status === 'starting' && (
          <Spinner
            aria-hidden
            role="presentation"
            data-testid={`session-panel-launch-spinner-${name}`}
            className="size-3"
          />
        )}
        {status}
      </span>
    );
  }
  return (
    <>
      {status === 'failed' && <span className="pr-6 text-fail">failed</span>}
      {status !== 'failed' && (
        <span data-testid={`session-panel-launch-start-${name}`}>
          <PlayIcon
            className="size-3 opacity-0 group-hover/launch:opacity-100 group-focus-within/launch:opacity-100 transition-colors group-hover/launch:text-accent-ink group-has-focus-visible/launch:text-accent-ink"
            fill="currentColor"
            aria-hidden
          />
        </span>
      )}
    </>
  );
}

const STATUS_LABEL: Record<LaunchRow['status'], string> = {
  starting: ', starting',
  running: ', running',
  failed: ', failed',
  stopped: '',
};

interface LaunchRowViewProps {
  row: LaunchRow;
  disabled: boolean;
  onActivate: () => void;
  onRestart: () => void;
  onStop: () => void;
}

function LaunchRowView({ row, disabled, onActivate, onStop, onRestart }: LaunchRowViewProps) {
  const rowRef = useRef<HTMLButtonElement>(null);
  const onStopGone = useFocusReturn(rowRef);
  const action = row.live || row.status === 'failed' ? `Open console of ${row.name}` : `Start ${row.name}`;
  return (
    <div className={LAUNCH_ROW}>
      <Hint label={action}>
        <PanelRow
          ref={rowRef}
          data-testid={`session-panel-launch-row-${row.name}`}
          data-live={row.live}
          aria-label={`${action}${STATUS_LABEL[row.status]}`}
          disabled={disabled}
          onClick={onActivate}
          icon={row.config.preview ? <Eye /> : <Terminal />}
          label={row.name}
          value={<LaunchValue row={row} />}
        />
      </Hint>
      {row.status === 'failed' && !disabled && (
        <Hint label="Restart">
          <button
            type="button"
            className="absolute inset-y-0 right-2 grid w-6 place-items-center rounded opacity-0 group-hover/launch:opacity-100 group-focus-within/launch:opacity-100 focus-visible:focus-line-inset"
            data-testid={'session-panel-launch-restart-' + row.name}
            aria-label={'Restart ' + row.name}
            onClick={onRestart}
          >
            <PlayIcon
              className="size-3 text-muted-foreground group-hover/launch:text-accent-ink group-has-focus-visible/launch:text-accent-ink"
              fill="currentColor"
            />
          </button>
        </Hint>
      )}
      {row.live && !disabled && (
        <LaunchStop
          name={row.name}
          testId={`session-panel-launch-stop-${row.name}`}
          onStop={onStop}
          onFocusLost={onStopGone}
        />
      )}
    </div>
  );
}

function NoRows({ state, onRetry }: { state: LaunchConfigsState; onRetry: () => void }) {
  const setUp = useSetUpLaunchConfigs();
  if (state === 'failed') {
    return (
      <div className="px-4 py-1">
        <StateRow
          state="failed"
          message="Couldn’t load the launches"
          reason="The worker didn’t answer"
          onRetry={onRetry}
          testId="session-panel-launch-retry"
        />
      </div>
    );
  }
  if (state === 'loading') {
    return (
      <PanelEmpty data-testid="session-panel-launch-loading">
        <StateRow state="loading" message="Loading launches…" onRetry={onRetry} testId="session-panel-launch-retry" />
      </PanelEmpty>
    );
  }
  return (
    <PanelRow
      data-testid="session-panel-launch-set-up"
      onClick={setUp}
      icon={<SET_UP_LAUNCH_ICON />}
      label={SET_UP_LAUNCH_LABEL}
    />
  );
}

export function LaunchSection({ port }: { port: number }) {
  const { projectId, chatId, draftFolder } = useActiveIdentity();
  const {
    configs,
    configsState,
    scopeStatuses,
    selectedConfigName,
    handleActivate,
    handleLaunch,
    handleStop,
    refetch,
  } = useLaunchActions(port, projectId, chatId, draftFolder);
  const rows = deriveLaunchRows(configs, scopeStatuses, selectedConfigName);

  return (
    <PanelSection section="launch" data-testid="session-panel-card-launch">
      {projectId == null ? (
        <PanelEmpty data-testid="session-panel-launch-empty">{NO_PROJECT_LAUNCH_LABEL}</PanelEmpty>
      ) : rows.length === 0 ? (
        <NoRows state={configsState} onRetry={refetch} />
      ) : (
        rows.map((row) => (
          <LaunchRowView
            key={row.name}
            row={row}
            disabled={chatId == null}
            onActivate={() => handleActivate(row.config, row.status === 'failed')}
            onRestart={() => void handleLaunch(row.config)}
            onStop={() => handleStop(row.config)}
          />
        ))
      )}
    </PanelSection>
  );
}
