import { lazy, Suspense, useEffect, useRef, useState, type ComponentProps } from 'react';
import { PlusIcon } from 'lucide-react';
import type { BotDirectory, Project, ProjectBot } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import type { useProjectKnowledge } from '../../cloud/project-knowledge';
import { useSharedWork } from '../../cloud/workspace';
import { useDaemonPort } from '../../sessions/runtime/daemon-port-context';
import { openDirectConversation } from '../../shared-bots/api';
import { useAudience, type Audience, type Scope } from '../../shared-bots/audience';
import { refreshSharedBots, useSharedBotList, type BotList } from '../../shared-bots/bots';
import { refreshBots, useOpenBot } from '../bot-directory';
import { NewBotDialog } from '../NewBotDialog';
import { MacBotsLink } from '../placement/MacBotsLink';
import { useProjectSettings } from '../project-settings-store';
import { BotDialogs, type Asked } from './BotDialogs';
import { BotMenu, CoordinatorMenu } from './BotMenu';
import type { BotRow } from './bot-rows';
import { CoordinatorSettings } from './CoordinatorSettings';
import { Failure } from './Failure';
import { OtherBots } from './OtherBots';
import { SharedBotVoiceSetting } from './SharedBotVoiceSetting';
import { TabAction } from './tab-action';
import { useBotRows } from './use-bot-rows';
import type { Waiting } from './use-waiting';

const Templates = lazy(async () => ({ default: (await import('../../bot-templates')).BotTemplates }));

interface Props {
  project: Project;
  directory: BotDirectory;
  access: ReturnType<typeof useProjectKnowledge>;
  waiting?: Waiting;
  memoryKey: string;
  reload: () => void;
  showGeneral: () => void;
}

const loadingShared = (waiting?: Waiting, list?: BotList) =>
  waiting ? waiting.state === 'loading' : !list || list.status === 'loading';

function SharedStatus({ waiting, list }: { waiting?: Waiting; list?: BotList }) {
  if (loadingShared(waiting, list))
    return (
      <p role="status" className="px-0.5 py-3 text-sm text-muted-foreground">
        Loading shared bots…
      </p>
    );
  if (waiting)
    return (
      <p role="status" className="px-0.5 py-3 text-sm text-muted-foreground" data-testid="shared-bots-waiting">
        Shared bots and templates appear when Mainframe Cloud is reachable.
      </p>
    );
  if (list?.status !== 'failed') return null;
  return (
    <div className="px-0.5 py-3">
      <Failure>Couldn’t load shared bots. They’ll appear when the project reconnects.</Failure>
    </div>
  );
}

type TemplatesProps = Omit<ComponentProps<typeof Templates>, 'project' | 'transport'> & {
  access: NonNullable<Props['access']>;
};

function SharedTemplates({ access, ...props }: TemplatesProps) {
  return (
    <Suspense fallback={null}>
      <Templates
        key={access.project.membershipId}
        project={access.project}
        transport={access.account.transport}
        {...props}
      />
    </Suspense>
  );
}

function AddBot({ projectId }: { projectId: string }) {
  const [adding, add] = useState(false);
  return (
    <TabAction>
      <Button size="sm" data-testid="project-bots-add" onClick={() => add(true)}>
        <PlusIcon />
        New bot…
      </Button>
      {adding && <NewBotDialog id={projectId} close={() => add(false)} />}
    </TabAction>
  );
}

function useOpenRow(projectId: string) {
  const openBot = useOpenBot();
  return (row: BotRow) => {
    if (row.shared) openDirectConversation(projectId, row.id);
    else void openBot(projectId, row.remote ?? row.bot);
  };
}

/** Brings the coordinator's settings into view when the project's header asks for them. */
function useCoordinatorTarget(ready: boolean) {
  const target = useRef<HTMLButtonElement>(null);
  const { coordinatorAsked, coordinatorShown } = useProjectSettings();
  useEffect(() => {
    if (!coordinatorAsked || !ready) return;
    target.current?.scrollIntoView({ block: 'center' });
    target.current?.focus();
    coordinatorShown();
  }, [coordinatorAsked, coordinatorShown, ready]);
  return target;
}

function useChanged(projectId: string, reload: () => void) {
  const port = useDaemonPort();
  return (row: BotRow) => {
    if (row.shared) return void refreshSharedBots(projectId);
    void refreshBots(port, projectId, row.everywhere);
    reload();
  };
}

function Bots(props: Props & { scope?: Scope; audience?: Audience; list?: BotList }) {
  const { project, directory, access, waiting, audience, list } = props;
  const open = useOpenRow(project.id);
  const { rows, origin, reload } = useBotRows(project.id, directory, audience);
  const [asked, ask] = useState<Asked>();
  const [sharing, share] = useState<ProjectBot>();
  const coordinator = rows.find((row) => row.kind === 'coordinator');
  const others = rows.filter((row) => row.kind !== 'coordinator');
  const shareable = others.flatMap((row) => (row.kind === 'private' && row.bot ? [row.bot] : []));
  const settings = useCoordinatorTarget(!!coordinator);
  const changed = useChanged(project.id, reload);
  const menu = { role: waiting ? ('unknown' as const) : access?.project.role, ask };
  const isShared = !!(access || waiting);
  return (
    <div className="grid grid-cols-1 gap-5" data-testid="project-bots">
      <AddBot projectId={project.id} />
      {coordinator?.bot && (
        <CoordinatorSettings
          {...props}
          row={coordinator}
          coordinator={coordinator.bot}
          origin={origin}
          handsOut={others.some((row) => row.kind === 'private')}
          menu={<CoordinatorMenu {...menu} row={coordinator} />}
          firstRef={settings}
        />
      )}
      <OtherBots
        rows={others}
        incomplete={isShared && loadingShared(waiting, list)}
        open={open}
        menu={(row) => <BotMenu {...menu} row={row} share={share} />}
      >
        <MacBotsLink origin={origin} projectName={project.name} />
        {isShared && <SharedStatus waiting={waiting} list={list} />}
      </OtherBots>
      {access && others.some((row) => row.kind === 'shared') && <SharedBotVoiceSetting access={access} />}
      {access && (
        <SharedTemplates
          access={access}
          bots={shareable}
          sharing={sharing}
          onShareClosed={() => share(undefined)}
          localId={project.id}
        />
      )}
      <BotDialogs
        {...props}
        access={access ?? props.scope ?? null}
        asked={asked}
        origin={origin}
        close={() => ask(undefined)}
        changed={changed}
      />
    </div>
  );
}

function SharedProjectBots({ scope, ...props }: Props & { scope: Scope; list?: BotList }) {
  return <Bots {...props} scope={scope} audience={useAudience(scope)} />;
}

export function BotsTab(props: Props) {
  const { scope: live, list } = useSharedBotList(props.project.id);
  const work = useSharedWork(props.project.id);
  // An outage hides the shared rows, not a dialog with unsaved text.
  const scope = live ?? (work?.openProject && { account: work.account, project: work.openProject });
  return scope ? <SharedProjectBots {...props} scope={scope} list={list} /> : <Bots {...props} />;
}
