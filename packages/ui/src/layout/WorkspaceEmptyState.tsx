/**
 * WorkspaceEmptyState — the inline card the workspace shows while it has no tabs.
 *
 * Not a menu: it has no trigger and is always visible, so it stays a Card of
 * rows rather than a DropdownMenu. The rows are ghost Buttons, which is what a
 * full-width action row is in v2 — hand-rolled row markup would just re-declare
 * the button's own hover, focus ring and disabled handling.
 *
 * data-testid:
 *   workspace-empty-state              — the card
 *   workspace-picker-open-file         — Open file…
 *   workspace-picker-view-changes      — View changes…
 *   workspace-picker-recent-<path>     — a recently-changed file
 *   workspace-picker-open-url          — Open URL… (swaps in the inline entry)
 *   workspace-picker-new-terminal      — New terminal
 *   workspace-picker-launch-<config>   — a launch configuration: starts it, or opens a live one's console
 *   workspace-picker-launch-stop-<config> — its Stop, while it is live
 *   workspace-picker-set-up-launch     — Set up launch configurations, when the project has none
 */
import { chordHint } from '@/features/shortcuts/chord-hint';
import { useRef, useState, type Ref } from 'react';
import { ChevronRight, Eye, FileText, GitCompare, Globe, Terminal } from 'lucide-react';
import type { LaunchConfiguration, LaunchProcessStatus } from '@qlan-ro/mainframe-types';
import { FadeLabel } from '@/components/ui/fade-label';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { isLaunchStatusLive } from '@/features/run/derive-launch-control';
import { LAUNCH_ROW, LAUNCH_VALUE_AWAY, LaunchStop } from '@/features/run/LaunchStop';
import { useLaunchActions } from '@/features/run/use-launch-actions';
import {
  SET_UP_LAUNCH_ICON,
  SET_UP_LAUNCH_LABEL,
  useSetUpLaunchConfigs,
} from '@/features/run/use-set-up-launch-configs';
import { NO_PROJECT_LAUNCH_LABEL } from '@/features/session-panel/launch-view';
import { useFocusReturn } from '@/features/session-panel/use-row-focus';
import { LoadError } from '@/features/settings/panes/shared/LoadState';
import { workspaceFileActions } from '@/features/files/workspace-file-actions';
import { useRecentFiles } from '@/features/files/use-recent-files';
import { cn } from '@/lib/utils';
import { WorkspaceUrlEntry } from './WorkspaceUrlEntry';

interface RowProps {
  testid: string;
  icon: React.ReactNode;
  label: string;
  hint?: string;
  hintClassName?: string;
  shortcut?: string | null;
  chevron?: boolean;
  onClick?: () => void;
  ref?: Ref<HTMLButtonElement>;
}

function PickerRow({ testid, icon, label, hint, hintClassName, shortcut, chevron, onClick, ref }: RowProps) {
  return (
    <Button
      ref={ref}
      data-testid={testid}
      variant="ghost"
      size="sm"
      onClick={onClick}
      className="h-8 w-full justify-start gap-2.5 rounded-lg border-0 px-2 text-body font-normal text-ink-secondary hover:bg-sidebar-accent [&>svg]:size-4"
    >
      {icon}
      <FadeLabel className="flex-1 text-left">{label}</FadeLabel>
      {hint && (
        <span className={cn('shrink-0 font-mono text-caption/[1.45] text-muted-foreground', hintClassName)}>
          {hint}
        </span>
      )}
      {shortcut && (
        <kbd aria-hidden className="font-mono text-caption/[1.45] text-muted-foreground">
          {shortcut}
        </kbd>
      )}
      {chevron && <ChevronRight className="size-3 shrink-0 text-muted-foreground" />}
    </Button>
  );
}

/** A group label inside the card — the same eyebrow the add-menu uses for its groups. */
function RowLabel({ children }: { children: React.ReactNode }) {
  return <div className="px-2 pt-1.5 pb-1 text-xs font-medium text-muted-foreground">{children}</div>;
}

interface LaunchConfigRowProps {
  config: LaunchConfiguration;
  status: LaunchProcessStatus | undefined;
  onActivate: () => void;
  onStop: () => void;
}

/** Open-a-file rows + the recently-changed files of the active session. */
function FileRows() {
  const { projectId, chatId } = useActiveIdentity();
  const port = useDaemonPort();
  const recent = useRecentFiles(port, projectId ?? undefined, chatId ?? undefined, 3);
  return (
    <>
      <PickerRow
        testid="workspace-picker-view-changes"
        icon={<GitCompare className="text-muted-foreground" />}
        label="View changes…"
        chevron
        onClick={() => emitSurfaceIntent({ type: 'open-review' })}
      />
      {recent.length > 0 && (
        <>
          <RowLabel>Recent</RowLabel>
          {recent.map((f) => (
            <PickerRow
              key={f.path}
              testid={`workspace-picker-recent-${f.path}`}
              icon={<FileText className="text-muted-foreground" />}
              label={f.path}
              onClick={() => emitSurfaceIntent({ type: 'open-file', path: f.path })}
            />
          ))}
        </>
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
        label={config.name}
        hint={live ? status : config.preview ? 'preview' : 'process'}
        hintClassName={live ? cn('text-live', LAUNCH_VALUE_AWAY) : undefined}
        onClick={onActivate}
      />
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

const NOTICE = 'px-2 py-2 text-xs text-muted-foreground';

function LaunchRows() {
  const { projectId, chatId } = useActiveIdentity();
  const { configs, configsState, scopeStatuses, handleActivate, handleStop, refetch } = useLaunchActions(
    useDaemonPort(),
    projectId,
    chatId,
  );
  const setUp = useSetUpLaunchConfigs();
  if (projectId == null) return <div className={NOTICE}>{NO_PROJECT_LAUNCH_LABEL}</div>;
  if (configs.length > 0) {
    return configs.map((config) => (
      <LaunchConfigRow
        key={config.name}
        config={config}
        status={scopeStatuses[config.name]}
        onActivate={() => handleActivate(config)}
        onStop={() => handleStop(config)}
      />
    ));
  }
  if (configsState === 'loading') return <div className={NOTICE}>Loading launch configurations…</div>;
  if (configsState === 'failed') {
    return (
      <div className="px-2 py-1">
        <LoadError
          message="Couldn’t load launch configurations."
          onRetry={refetch}
          testId="workspace-picker-launch-retry"
        />
      </div>
    );
  }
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
  const [urlEntryOpen, setUrlEntryOpen] = useState(false);
  const { projectId } = useActiveIdentity();
  return (
    <>
      {workspaceFileActions(projectId).map(({ id, label, icon: Icon, run }) => (
        <PickerRow
          key={id}
          testid={`workspace-picker-${id}`}
          icon={<Icon className="text-muted-foreground" />}
          label={label}
          chevron
          onClick={() => void run()}
        />
      ))}
      <PickerRow
        testid="workspace-picker-new-terminal"
        icon={<Terminal className="text-muted-foreground" />}
        label="New terminal"
        shortcut={chordHint('workspace.new-terminal')}
        hint="zsh"
        onClick={() => emitSurfaceIntent({ type: 'new-terminal' })}
      />
      {urlEntryOpen ? (
        <div className="flex px-2 py-1">
          <WorkspaceUrlEntry onDone={() => setUrlEntryOpen(false)} />
        </div>
      ) : (
        <PickerRow
          testid="workspace-picker-open-url"
          icon={<Globe className="text-muted-foreground" />}
          label="Open URL…"
          shortcut={chordHint('workspace.new-url-tab')}
          onClick={() => setUrlEntryOpen(true)}
        />
      )}
      <RowLabel>Launch configurations</RowLabel>
      <LaunchRows />
    </>
  );
}

export function WorkspaceEmptyState() {
  return (
    <div className="flex flex-1 items-center justify-center overflow-hidden p-6">
      {/* max-h-full + min-h-0: in a short window the card must shrink and
          scroll its rows rather than clip top and bottom against the centering. */}
      <Card
        data-testid="workspace-empty-state"
        className="max-h-full w-[min(300px,100%)] gap-0 overflow-hidden border-0 bg-transparent py-0 shadow-none ring-0"
      >
        <div className="flex min-h-0 flex-col overflow-y-auto">
          <h3 className="mb-2 ml-2 text-control/[1.45] font-semibold">Open in the workspace</h3>
          <RunRows />
          <Separator className="my-1" />
          <FileRows />
        </div>
        <div className="shrink-0 border-t border-border px-3 py-1.5 font-mono text-xs text-muted-foreground">
          files, terminals, and previews share this surface
        </div>
      </Card>
    </div>
  );
}
