import { SectionHeader } from '@/components/ui/section-header';
import { LaunchState } from './LaunchState';
import { useReopenWorkspaceTab } from './use-reopen-workspace-tab';
import { chordHint } from '@/features/shortcuts/chord-hint';
import { useRef, type Ref } from 'react';
import { Eye, GitCompare, Globe, RotateCcw, Terminal } from 'lucide-react';
import type { LaunchConfiguration, LaunchProcessStatus } from '@qlan-ro/mainframe-types';
import { FadeLabel } from '@/components/ui/fade-label';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DropdownMenuShortcut } from '@/components/ui/dropdown-menu';
import { Separator } from '@/components/ui/separator';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { isLaunchStatusLive } from '@/features/run/derive-launch-control';
import { LAUNCH_ROW, LAUNCH_VALUE_AWAY, LaunchStop } from '@/features/run/LaunchStop';
import { LaunchName, useLaunchList } from '@/features/run/launch-list';
import { useLaunchActions } from '@/features/run/use-launch-actions';
import {
  SET_UP_LAUNCH_ICON,
  SET_UP_LAUNCH_LABEL,
  useSetUpLaunchConfigs,
} from '@/features/run/use-set-up-launch-configs';
import { NO_PROJECT_LAUNCH_LABEL } from '@/features/session-panel/launch-view';
import { useFocusReturn } from '@/features/session-panel/use-row-focus';
import { StateRow } from '@/features/shared/StateRow';
import { workspaceFileActions } from '@/features/files/workspace-file-actions';
import { useRecentFiles } from '@/features/files/use-recent-files';

interface RowProps {
  testid: string;
  icon: React.ReactNode;
  label: React.ReactNode;
  hint?: string;
  shortcut?: string | null;
  path?: string;
  children?: React.ReactNode;
  onClick?: () => void;
  ref?: Ref<HTMLButtonElement>;
}

function PickerRow({ testid, icon, label, hint, shortcut, path, children, onClick, ref }: RowProps) {
  return (
    <Button
      ref={ref}
      data-testid={testid}
      variant="ghost"
      onClick={onClick}
      className="group/launch w-full justify-start gap-2.5 rounded-lg border-0 px-2 text-body font-normal text-ink-secondary hover:bg-sidebar-accent [&>svg]:size-4"
    >
      {icon}
      <FadeLabel tooltip={path} className="flex-1 text-left">
        {label}
      </FadeLabel>
      {hint && (
        <FadeLabel tooltip={path} className="max-w-1/2 text-xs text-muted-foreground">
          {hint}
        </FadeLabel>
      )}
      {shortcut && <DropdownMenuShortcut aria-hidden>{shortcut}</DropdownMenuShortcut>}
      {children}
    </Button>
  );
}

interface LaunchConfigRowProps {
  config: LaunchConfiguration;
  status: LaunchProcessStatus | undefined;
  onActivate: () => void;
  onStop: () => void;
}

function FileRows() {
  const { projectId, chatId, draftFolder } = useActiveIdentity();
  const files = useRecentFiles(useDaemonPort(), projectId, chatId, draftFolder, Infinity);
  return (
    <>
      {files.length > 0 && (
        <SectionHeader>
          {files.length} changed {files.length === 1 ? 'file' : 'files'}
        </SectionHeader>
      )}
      {files.slice(0, 3).map(({ path }) => (
        <PickerRow
          key={path}
          testid={`workspace-picker-recent-${path}`}
          icon={null}
          path={path}
          label={path.split('/').pop()!}
          hint={path.split('/').slice(0, -1).join('/')}
          onClick={() => emitSurfaceIntent({ type: 'open-file', path })}
        />
      ))}
      {files.length > 0 && (
        <PickerRow
          testid="workspace-picker-view-changes"
          icon={<GitCompare className="text-muted-foreground" />}
          label="View changes…"
          shortcut={chordHint('app.review')}
          onClick={() => emitSurfaceIntent({ type: 'open-review' })}
        />
      )}
    </>
  );
}

function LaunchConfigRow({ config, status, onActivate, onStop }: LaunchConfigRowProps) {
  const rowRef = useRef<HTMLButtonElement>(null);
  const onStopGone = useFocusReturn(rowRef);
  const live = isLaunchStatusLive(status);
  const Icon = config.preview ? Eye : Terminal;
  return (
    <div className={LAUNCH_ROW}>
      <PickerRow
        ref={rowRef}
        testid={`workspace-picker-launch-${config.name}`}
        icon={<Icon className="text-muted-foreground" />}
        label={<LaunchName config={config} />}
        onClick={onActivate}
      >
        <LaunchState status={status} className={LAUNCH_VALUE_AWAY} />
      </PickerRow>
      {live && (
        <LaunchStop
          name={config.name}
          testId={`workspace-picker-launch-stop-${config.name}`}
          onStop={onStop}
          onFocusLost={onStopGone}
        />
      )}
    </div>
  );
}

const NOTICE = 'px-2 py-1';

function LaunchRows() {
  const { projectId, chatId, draftFolder } = useActiveIdentity();
  const { configs, configsState, configsFailure, scopeStatuses, handleActivate, handleStop, refetch } =
    useLaunchActions(useDaemonPort(), projectId, chatId, draftFolder);
  const setUp = useSetUpLaunchConfigs();
  const list = useLaunchList(configs, scopeStatuses);
  if (projectId == null)
    return (
      <div className={NOTICE}>
        <StateRow state="empty" message={NO_PROJECT_LAUNCH_LABEL} />
      </div>
    );
  const failure = configsFailure !== undefined && (
    <div className={NOTICE}>
      <StateRow
        state="failed"
        message="Couldn’t load"
        reason={configsFailure}
        onRetry={refetch}
        testId="workspace-picker-launch-retry"
      />
    </div>
  );
  if (configs.length > 0) {
    return (
      <>
        {list.shown.map((config) => (
          <LaunchConfigRow
            key={config.name}
            config={config}
            status={scopeStatuses[config.name]}
            onActivate={() => handleActivate(config)}
            onStop={() => handleStop(config)}
          />
        ))}
        {list.more && (
          <PickerRow testid="workspace-picker-launch-all" icon={null} label={list.more} onClick={list.toggle} />
        )}
        {list.from && <p className="px-2 py-1 text-xs text-muted-foreground">{list.from}</p>}
        {failure}
      </>
    );
  }
  if (configsState === 'loading')
    return (
      <div className={NOTICE}>
        <StateRow
          state="loading"
          message="Loading launch configurations…"
          onRetry={refetch}
          testId="workspace-picker-launch-retry"
        />
      </div>
    );
  if (failure) return failure;
  return (
    <PickerRow
      testid="workspace-picker-set-up-launch"
      icon={<SET_UP_LAUNCH_ICON className="text-muted-foreground" />}
      label={SET_UP_LAUNCH_LABEL}
      onClick={setUp}
    />
  );
}

/** URL + terminal rows, then the project's launch configurations. */
function RunRows() {
  const { projectId } = useActiveIdentity();
  return (
    <>
      {workspaceFileActions(projectId).map(({ id, label, icon: Icon, run }) => (
        <PickerRow
          key={id}
          testid={`workspace-picker-${id}`}
          icon={<Icon className="text-muted-foreground" />}
          label={label}
          shortcut={id === 'search-files' ? chordHint('workspace.search-files') : null}
          onClick={() => void run()}
        />
      ))}
      <PickerRow
        testid="workspace-picker-new-terminal"
        icon={<Terminal className="text-muted-foreground" />}
        label="New terminal"
        shortcut={chordHint('workspace.new-terminal')}
        onClick={() => emitSurfaceIntent({ type: 'new-terminal' })}
      />
      <PickerRow
        testid="workspace-picker-open-url"
        icon={<Globe className="text-muted-foreground" />}
        label="Open URL…"
        shortcut={chordHint('workspace.new-url-tab')}
        onClick={() => emitSurfaceIntent({ type: 'open-url-tab' })}
      />
      <Separator className="my-1" />
      <SectionHeader>Launch configurations</SectionHeader>
      <LaunchRows />
    </>
  );
}

export function WorkspaceEmptyState() {
  const reopen = useReopenWorkspaceTab();
  return (
    <div className="flex flex-1 items-center justify-center overflow-hidden p-6">
      {/* max-h-full + min-h-0: in a short window the card must shrink and
          scroll its rows rather than clip top and bottom against the centering. */}
      <Card
        data-testid="workspace-empty-state"
        className="max-h-full w-[min(300px,100%)] gap-0 overflow-hidden border-0 bg-transparent py-0 shadow-none ring-0"
      >
        <div className="flex min-h-0 flex-col overflow-y-auto">
          <h3 className="mb-2 ml-2 text-label font-medium text-muted-foreground">Open in the workspace</h3>
          <RunRows />
          <Separator className="my-1 last:hidden" />
          <FileRows />
          {reopen && (
            <PickerRow
              testid="workspace-picker-reopen"
              icon={<RotateCcw />}
              label={reopen.label}
              onClick={reopen.run}
            />
          )}
        </div>
      </Card>
    </div>
  );
}
