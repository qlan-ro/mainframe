'use client';

/**
 * The branch picker of a new session (K7): its button, and what each pick in
 * its menu (`DraftBranchMenu`) does to the draft.
 *
 * Picking a branch with a new worktree on sets what it starts from. Without
 * one it checks the branch out, as today's branch menu does, asking first when
 * the checkout has uncommitted changes.
 */
import { FadeLabel } from '@/components/ui/fade-label';
import { useMemo, useRef, useState } from 'react';
import { ChevronDown, FolderGit2, FolderPlus, Monitor, Timer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { BranchPopover } from '@/features/git/BranchPopover';
import { useBranchActions } from '@/features/git/use-branch-actions';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { patchDraftConfig, type DraftCfg } from '@/features/sessions/runtime/draft-config';
import { abandonCreateForLocal } from '@/features/sessions/runtime/new-thread-coordinator';
import { watchPlace } from '@/features/sessions/new-thread/draft-place';
import { moveDraft } from '@/features/sessions/new-thread/move-draft';
import { useProjectsStore } from '@/store/projects';
import { ComposerHint } from '../composer-card-context';
import { useComposerHandoff } from '../use-composer-handoff';
import { draftEnvironment, environmentPatch, suggestBranchName, type DraftEnvironment } from './draft-environment';
import { TriggerLabel } from './draft-branch-labels';
import { DraftBranchMenu } from './DraftBranchMenu';
import { NewWorktreeContents } from './NewWorktreeContents';
import { useProjectBranch } from './project-branches';
import { confirmSwitch } from '@/features/git/confirm-switch';
import { useFolderSessions } from './use-folder-sessions';
import { useBranchData } from './use-branch-data';

const ENV_ICON = { local: Monitor, temporary: Timer, 'new-worktree': FolderPlus, worktree: FolderGit2 } as const;

interface BranchProps {
  localId: string;
  projectId: string;
  draft: DraftCfg;
}

function chooseEnvironment(localId: string, draft: DraftCfg, next: DraftEnvironment) {
  const patch = environmentPatch(next);
  moveDraft(localId, draft, { ...draft, ...patch }, () => {
    abandonCreateForLocal(localId);
    patchDraftConfig(localId, patch);
  });
}

function useBranchPicker({ localId, projectId, draft }: BranchProps) {
  const port = useDaemonPort();
  const projectPath = useProjectsStore((s) => s.projects.find((candidate) => candidate.id === projectId)?.path);
  const selectedFolder = draft.boundProjectPath;
  const actualFolder = selectedFolder ?? projectPath;
  const { active, lastUse } = useFolderSessions(projectId, projectPath);
  const busy = active(actualFolder);
  const [open, setOpen] = useState(false);
  const [managing, setManaging] = useState(false);
  const offer = busy.length > 0 && draftEnvironment(draft).kind === 'local';
  const data = useBranchData(port, projectId, selectedFolder, actualFolder, open || offer);
  const { branch: current, reload } = useProjectBranch(port, projectId, actualFolder, selectedFolder);
  const { handleCheckout } = useBranchActions({
    port,
    projectId,
    folder: selectedFolder,
    current,
    onSwitchedBack: reload,
  });
  const env = draftEnvironment(draft);
  const canUseGit = data.branches != null && data.error == null;
  const worktrees = useMemo(
    () => data.worktrees.filter((wt) => actualFolder == null || wt.path !== actualFolder),
    [data.worktrees, actualFolder],
  );
  const checked = env.kind === 'new-worktree' ? env.base : env.kind === 'local' ? current : null;

  return {
    port,
    projectId,
    localId,
    selectedFolder,
    busy,
    lastUse,
    open,
    setOpen,
    managing,
    setManaging,
    offer,
    data,
    current,
    reload,
    handleCheckout,
    env,
    runsHere: env.kind === 'local' || env.kind === 'temporary',
    canUseGit,
    set: (next: DraftEnvironment) => chooseEnvironment(localId, draft, next),
    worktrees,
    checked,
  };
}

type Picker = ReturnType<typeof useBranchPicker>;

function branchActions(picker: Picker) {
  const { busy, env, current, localId, set, handleCheckout, reload, setOpen } = picker;
  /** Asks before the files under a working agent change. */
  const mayCheckout = async (name: string): Promise<boolean> =>
    busy.length === 0 ||
    confirmSwitch(
      name,
      busy.map(({ title }) => title?.trim() || 'Untitled session'),
    );

  const pickBranch = async (name: string) => {
    if (env.kind === 'new-worktree') set({ ...env, base: name });
    else {
      const stillHere = watchPlace(localId);
      if (name !== current && busy.length > 0 && (!(await mayCheckout(name)) || !stillHere())) return;
      if (env.kind === 'worktree') set({ kind: 'local' });
      if (name !== current) void handleCheckout(name).then(reload);
    }
    setOpen(false);
  };

  return { mayCheckout, pickBranch };
}
function worktreeActions(picker: Picker) {
  const { canUseGit, setOpen, setManaging, data, worktrees, current, set } = picker;
  const openManager = () => {
    if (!canUseGit) return;
    setOpen(false);
    setManaging(true);
  };
  const suggested = () =>
    suggestBranchName(
      data.branches?.local.map((branch) => branch.name) ?? [],
      worktrees.map((wt) => wt.path),
    );
  const toggleNewWorktree = () => {
    if (canUseGit) {
      set({ kind: 'new-worktree', base: current ?? 'main', branchName: suggested() });
    }
  };
  const toggleTemporary = () => {
    set({ kind: 'temporary' });
    setOpen(false);
  };

  return { openManager, toggleNewWorktree, toggleTemporary };
}

function trigger({ env, current, open }: Picker) {
  const Icon = ENV_ICON[env.kind];
  return (
    <ComposerHint label="Branch and worktree">
      <PopoverTrigger asChild>
        <button
          type="button"
          data-testid="composer-branch-picker"
          data-env={env.kind}
          aria-label="Branch and where it runs"
          className={cn(
            'inline-flex h-7 min-w-0 items-center gap-1.5 rounded-md px-2 text-body text-ink-secondary hover:bg-sidebar-accent focus-visible:focus-line',
            open && 'bg-sidebar-accent',
          )}
        >
          <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <FadeLabel>
            <TriggerLabel env={env} branch={current} />
          </FadeLabel>
          <ChevronDown className="size-3 shrink-0 text-muted-foreground" aria-hidden />
        </button>
      </PopoverTrigger>
    </ComposerHint>
  );
}

function branchMenu(
  picker: Picker,
  pickBranch: ReturnType<typeof branchActions>['pickBranch'],
  actions: ReturnType<typeof worktreeActions>,
) {
  const { data, worktrees, env, checked, canUseGit, lastUse, current, set, setOpen } = picker;
  const { port, projectId, selectedFolder, localId } = picker;
  const { openManager, toggleNewWorktree, toggleTemporary } = actions;
  return (
    <PopoverContent
      data-testid="composer-branch-menu"
      align="start"
      side="top"
      sideOffset={6}
      className="w-78 gap-0 p-0"
    >
      <DraftBranchMenu
        data={data}
        worktrees={worktrees}
        env={env}
        checked={checked}
        canUseGit={canUseGit}
        lastUse={lastUse}
        onCreateWorktree={(branchName) => {
          if (!canUseGit || !current) return;
          set({ kind: 'new-worktree', base: env.kind === 'new-worktree' ? env.base : current, branchName });
          setOpen(false);
        }}
        onPickBranch={pickBranch}
        onLocal={() => set({ kind: 'local' })}
        onToggleNewWorktree={toggleNewWorktree}
        onToggleTemporary={toggleTemporary}
        onPickWorktree={(branch, path) => {
          set({ kind: 'worktree', branch, path });
          setOpen(false);
        }}
        onManage={openManager}
        contents={<NewWorktreeContents port={port} projectId={projectId} folder={selectedFolder} localId={localId} />}
      />
    </PopoverContent>
  );
}

export function DraftBranchPicker(props: BranchProps) {
  const anchor = useRef<HTMLButtonElement>(null);
  const composer = useComposerHandoff(anchor);
  const picker = useBranchPicker(props);

  const { mayCheckout, pickBranch } = branchActions(picker);
  const actions = worktreeActions(picker);
  return (
    <>
      <BranchPopover
        port={picker.port}
        projectId={picker.projectId}
        folder={picker.selectedFolder}
        open={picker.managing}
        onOpenChange={picker.setManaging}
        onBranchChanged={picker.reload}
        mayCheckout={mayCheckout}
        agentComposer={picker.runsHere ? composer : undefined}
      >
        <button ref={anchor} type="button" tabIndex={-1} aria-hidden className="pointer-events-none -mr-1 h-7 w-0" />
      </BranchPopover>
      <Popover open={picker.open} onOpenChange={picker.setOpen}>
        {trigger(picker)}
        {branchMenu(picker, pickBranch, actions)}
      </Popover>
      {picker.offer && picker.current && picker.canUseGit && (
        <span data-busy-note className="ml-auto flex h-7 min-w-0 items-center gap-2 pr-2 pl-2 text-body">
          <FadeLabel className="text-muted-foreground">
            <span role="status">
              {picker.busy.length} {picker.busy.length === 1 ? 'session is' : 'sessions are'} working in this folder
            </span>
          </FadeLabel>
          <Button
            type="button"
            variant="link"
            data-testid="composer-busy-worktree"
            className="h-6 px-0 text-body"
            onClick={actions.toggleNewWorktree}
          >
            Use a new worktree
          </Button>
        </span>
      )}
    </>
  );
}
