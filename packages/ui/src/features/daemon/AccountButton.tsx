import { FadeLabel } from '@/components/ui/fade-label';
import { Separator } from '@/components/ui/separator';
import { SectionHeader } from '@/components/ui/section-header';
import { useReconnectPhase } from '@/app/ConnectionStatusContext';
import { useState } from 'react';
import { Check, CircleAlert, CircleUserRound, Cloud, CloudOff, Plus } from 'lucide-react';
import type { DaemonMeta } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { openSettings } from '@/features/settings/open-settings';
import type { WorkerDialog } from '@/features/settings/panes/account/WorkerDialogs';
import { useWorkerStates } from '@/features/settings/panes/account/use-worker-states';
import { openWorkerSetup } from '@/features/worker-setup/view';
import { loadOnOpen, usePreload } from '@/lib/load-on-open';
import { mfToast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { cloudConfigured, useCloudAccount } from '../cloud/account';
import { CloudSignIn } from '../cloud/CloudAccess';
import { useKnownCloud } from '../cloud/known';
import { useActiveDaemon } from './active-daemon-context';
import { DAEMON_STATUS, DaemonGlyph } from './daemon-status';
import { isPersonalSsh } from './personal-worker';
import { useDaemonRegistry, type UseDaemonRegistryResult } from './use-daemon-registry';
import { useDaemonStatus } from './use-daemon-status';
import './AccountButton.css';

const WorkerDialogs = loadOnOpen(
  () => import('@/features/settings/panes/account/WorkerDialogs').then((m) => m.WorkerDialogs),
  ({ show }) => show(null),
);

const settings = () => openSettings('account');
const row = 'w-full justify-start gap-2 font-normal';
const divider = 'mx-2 my-1 data-horizontal:w-auto';

function useIdentity() {
  const profile = useCloudAccount((s) => s.account?.profile);
  const restoring = useCloudAccount((s) => s.restoring);
  const saved = useKnownCloud((s) => s.known?.profile);
  const ended = !!saved && !profile && !restoring;
  return {
    name: profile?.name ?? (restoring ? saved?.name : undefined),
    /** Whose sign-in ended. */
    past: ended ? saved.name : undefined,
    ended,
    restoring,
  };
}

function WorkerChoices({
  registry,
  choose,
}: {
  registry: UseDaemonRegistryResult;
  choose: (worker: DaemonMeta, repair: boolean) => void;
}) {
  const { stateOf } = useWorkerStates(registry.daemons, registry.activeId);
  return (
    <>
      <SectionHeader>Workers</SectionHeader>
      {registry.daemons.map((d) => {
        const state = stateOf(d);
        return (
          <Button
            key={d.id}
            variant="ghost"
            className={row}
            data-testid={'account-worker-' + d.id}
            onClick={() => choose(d, state === 'needs-repair')}
          >
            <DaemonGlyph kind={d.kind} />
            <FadeLabel className="flex-1 text-left">{d.label}</FadeLabel>
            {state !== 'unknown' && state !== 'connected' && (
              <span className={cn('text-xs', state === 'needs-repair' ? 'text-fail' : 'text-muted-foreground')}>
                {DAEMON_STATUS[state].word}
              </span>
            )}
            {registry.activeId === d.id && <Check aria-label="In use" />}
          </Button>
        );
      })}
    </>
  );
}

function useAccountActions() {
  const registry = useDaemonRegistry();
  const [open, setOpen] = useState(false);
  const [dialog, show] = useState<WorkerDialog | null>(null);
  const [login, setLogin] = useState(false);
  usePreload(WorkerDialogs);
  function run(action: () => void) {
    setOpen(false);
    action();
  }
  function choose(worker: DaemonMeta, repair: boolean) {
    setOpen(false);
    if (repair) show({ kind: isPersonalSsh(worker.id) ? 'ssh' : 'pair', repair: worker });
    else if (worker.id !== registry.activeId)
      void registry
        .switchTo(worker.id)
        .catch(() =>
          mfToast.error('Couldn’t switch to ' + worker.label, { description: 'Check the connection and try again.' }),
        );
  }
  return {
    registry,
    open,
    setOpen,
    choose,
    run,
    signIn: () => run(() => setLogin(true)),
    dialogs: (
      <>
        {login && <CloudSignIn close={() => setLogin(false)} />}
        {dialog && <WorkerDialogs registry={registry} dialog={dialog} show={show} />}
      </>
    ),
  };
}

function Identity({ identity, signIn }: { identity: ReturnType<typeof useIdentity>; signIn: () => void }) {
  const { name, ended, restoring } = identity;
  if (!name && (restoring || !cloudConfigured())) return null;
  return (
    <>
      {name ? (
        <SectionHeader>{restoring ? 'Signing in…' : 'Signed in as ' + name}</SectionHeader>
      ) : (
        <Button variant="ghost" className={row} data-testid="account-sign-in" onClick={signIn}>
          <Cloud />
          {ended ? 'Sign in again…' : 'Sign in to Mainframe Cloud…'}
        </Button>
      )}
      <Separator className={divider} />
    </>
  );
}

function AccountMenu({
  actions,
  identity,
}: {
  actions: ReturnType<typeof useAccountActions>;
  identity: ReturnType<typeof useIdentity>;
}) {
  const { registry, choose, run, signIn } = actions;
  return (
    <PopoverContent
      side="top"
      align="end"
      aria-label="Account and workers"
      className="max-h-(--radix-popover-content-available-height) gap-0.5 overflow-auto p-1.5"
    >
      <Identity identity={identity} signIn={signIn} />
      <WorkerChoices registry={registry} choose={choose} />
      <Separator className={divider} />
      <Button
        variant="ghost"
        className={row}
        data-testid="account-add-worker"
        onClick={() => run(() => openWorkerSetup())}
      >
        <Plus />
        Add worker…
      </Button>
      <Button variant="ghost" className={row} data-testid="account-settings" onClick={() => run(settings)}>
        <CircleUserRound />
        Account and workers…
      </Button>
    </PopoverContent>
  );
}

function useProblems(actions: ReturnType<typeof useAccountActions>, { ended, name }: ReturnType<typeof useIdentity>) {
  const statusOf = useDaemonStatus();
  const { target } = useActiveDaemon();
  const status = statusOf(target.id);
  const workers = actions.registry.daemons;
  const problems: { text: string; offline?: boolean; fix: () => void }[] = [];
  if (ended) problems.push({ text: 'Sign in again…', fix: cloudConfigured() ? actions.signIn : settings });
  const phase = useReconnectPhase();
  if (status === 'unreachable' && phase === 'offline')
    problems.push({ text: target.label + ' is offline', offline: true, fix: settings });
  if (status === 'needs-repair' && !workers.some((d) => d.id === target.id))
    problems.push({ text: 'Pair ' + target.label + ' again…', fix: settings });
  for (const worker of workers) {
    if (statusOf(worker.id) === 'needs-repair')
      problems.push({ text: 'Pair ' + worker.label + ' again…', fix: () => actions.choose(worker, true) });
  }
  const issue =
    problems.length > 1 ? { text: problems.length + ' things need you', offline: false, fix: settings } : problems[0];
  const label = [
    'Account and workers',
    name ?? (!ended && cloudConfigured() ? 'Signed out' : null),
    ...problems.map((p) => p.text),
  ]
    .filter(Boolean)
    .join(' · ');
  return { status, issue, label };
}

export function AccountButton({ selected }: { selected: boolean }) {
  const actions = useAccountActions();
  const identity = useIdentity();
  const { status, issue, label } = useProblems(actions, identity);
  return (
    <>
      {issue && (
        <Button
          variant="ghost"
          data-testid="account-attention"
          onClick={issue.fix}
          className="order-first w-full justify-start text-body font-normal"
        >
          {issue.offline ? <CloudOff className="text-muted-foreground" /> : <CircleAlert className="text-warning" />}
          <FadeLabel tooltip={label}>{issue.text}</FadeLabel>
        </Button>
      )}
      <Popover open={actions.open} onOpenChange={actions.setOpen}>
        <Hint label={label}>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              data-testid="sidebar-account"
              data-tut="daemon"
              aria-label={label}
              aria-pressed={selected}
              className={cn('text-muted-foreground', selected && 'bg-chrome-chip hover:bg-chrome-chip')}
            >
              <Avatar name={identity.name ?? identity.past} signedOut={!identity.name} />
              <span className="sr-only" aria-label={DAEMON_STATUS[status].label} />
            </Button>
          </PopoverTrigger>
        </Hint>
        <AccountMenu actions={actions} identity={identity} />
      </Popover>
      {actions.dialogs}
    </>
  );
}

function Avatar({ name, signedOut }: { name?: string; signedOut: boolean }) {
  return name ? (
    <span
      data-testid="sidebar-account-initial"
      className={cn(
        'flex size-5 items-center justify-center rounded-full text-xs font-semibold',
        signedOut ? 'bg-muted text-muted-foreground ring-1 ring-border' : 'bg-accent-fill text-primary-foreground',
      )}
    >
      {Array.from(name)[0]?.toUpperCase()}
    </span>
  ) : (
    <CircleUserRound aria-hidden className="size-4" />
  );
}
