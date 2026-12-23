/**
 * LaunchSection — every launch configuration in the project, with its live
 * state. A click starts a stopped one and opens the console of a live one, whose
 * Stop is a control of its own.
 *
 * This is where config SELECTION lives: starting a config here stamps it as
 * the selection (bold). There is deliberately no select-without-starting —
 * selection follows the run.
 *
 * `chatId` is mandatory on start and stop: the daemon derives the effective
 * worktree path from it, and the scope key is itself chatId-dependent, so a
 * stop issued without one looks up a different manager and finds no process.
 */
import { useRef } from 'react';
import { Eye, LoaderCircle, Terminal } from 'lucide-react';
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
import { LoadError, LoadingLine } from '@/features/settings/panes/shared/LoadState';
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
          <LoaderCircle
            data-testid={`session-panel-launch-spinner-${name}`}
            className="size-3 animate-spin motion-reduce:animate-none"
            aria-hidden
          />
        )}
        {status}
      </span>
    );
  }
  return (
    <>
      {status === 'failed' && <span className="text-fail">failed</span>}
      {/* The glyph is what the row does; the whole row acts. */}
      <span data-testid={`session-panel-launch-start-${name}`}>
        <PlayIcon
          className="size-3 transition-colors group-hover/launch:text-accent-ink group-has-focus-visible/launch:text-accent-ink"
          fill="currentColor"
          aria-hidden
        />
      </span>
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
  onStop: () => void;
}

function LaunchRowView({ row, disabled, onActivate, onStop }: LaunchRowViewProps) {
  const rowRef = useRef<HTMLButtonElement>(null);
  const onStopGone = useFocusReturn(rowRef);
  const action = row.live ? `Open console of ${row.name}` : `Start ${row.name}`;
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
          labelClassName={row.selected ? 'font-semibold text-foreground' : undefined}
          value={<LaunchValue row={row} />}
        />
      </Hint>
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
        <LoadError
          message="Couldn’t load launch configurations."
          onRetry={onRetry}
          testId="session-panel-launch-retry"
        />
      </div>
    );
  }
  if (state === 'loading') {
    return (
      <PanelEmpty data-testid="session-panel-launch-loading">
        <LoadingLine label="Loading launch configurations…" />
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
  const { projectId, chatId } = useActiveIdentity();
  const { configs, configsState, scopeStatuses, selectedConfigName, handleActivate, handleStop, refetch } =
    useLaunchActions(port, projectId, chatId);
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
            onActivate={() => handleActivate(row.config)}
            onStop={() => handleStop(row.config)}
          />
        ))
      )}
    </PanelSection>
  );
}
