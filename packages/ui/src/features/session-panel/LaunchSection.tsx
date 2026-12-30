import { Spinner } from '@/components/ui/spinner';
import { useRef } from 'react';
import { PlayIcon } from '@/components/ui/glyphs';
import { Hint } from '@/components/ui/hint';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { LAUNCH_ROW, LAUNCH_VALUE_AWAY, LaunchStop } from '@/features/run/LaunchStop';
import { LaunchName, useLaunchList } from '@/features/run/launch-list';
import { useLaunchActions } from '@/features/run/use-launch-actions';
import { StateRow } from '@/features/shared/StateRow';
import { cn } from '@/lib/utils';
import { deriveLaunchRows, type LaunchRow } from './launch-view';
import { PanelNote, PanelRow, PanelSection } from './PanelSection';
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
          label={<LaunchName config={row.config} />}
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

function LaunchesFailed({ onRetry }: { onRetry: () => void }) {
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
  const list = useLaunchList(configs, scopeStatuses);
  const rows = deriveLaunchRows(list.shown, scopeStatuses, selectedConfigName);
  if (configs.length === 0 && (projectId == null || configsState !== 'failed')) return null;

  return (
    <PanelSection section="launch" data-testid="session-panel-card-launch">
      {configs.length === 0 ? (
        <LaunchesFailed onRetry={refetch} />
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
      {list.more && (
        <PanelRow
          data-testid="session-panel-launch-all"
          aria-expanded={list.all}
          className="text-muted-foreground"
          label={list.more}
          onClick={list.toggle}
        />
      )}
      {list.from && <PanelNote className="min-h-6 text-xs text-muted-foreground">{list.from}</PanelNote>}
    </PanelSection>
  );
}
