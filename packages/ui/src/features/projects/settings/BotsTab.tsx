import { refreshCloud } from '@/features/cloud/workspace';
import { StateRow } from '@/features/shared/StateRow';
import { lazy, Suspense, useState, type ComponentProps } from 'react';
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
import { useProjectSettings } from '../project-settings-store';
import { NewBotDialog } from '../NewBotDialog';
import { MacBotsLink } from '../placement/MacBotsLink';
import { BotDialogs, type Asked } from './BotDialogs';
import { BotHeading } from './BotHeading';
import { BotMenu, CoordinatorMenu } from './BotMenu';
import type { BotRow } from './bot-rows';
import { CoordinatorSettings } from './CoordinatorSettings';
import { OtherBots } from './OtherBots';
import { SharedBotVoiceSetting } from './SharedBotVoiceSetting';
import { TabAction } from './tab-action';
import { useBotRows } from './use-bot-rows';
import { KeptForm } from '../../shared/KeptForm';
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
      <StateRow
        state="loading"
        message="Loading shared bots…"
        onRetry={refreshCloud}
        testId="shared-bots-loading-retry"
      />
    );
  if (waiting)
    return (
      <p role="status" className="py-3 text-sm text-muted-foreground" data-testid="shared-bots-waiting">
        Shared bots and templates appear when Mainframe Cloud is reachable.
      </p>
    );
  if (list?.status !== 'failed') return null;
  return (
    <StateRow
      state="failed"
      message="Couldn’t load shared bots"
      reason="Mainframe Cloud didn’t answer"
      onRetry={refreshCloud}
      testId="shared-bots-retry"
    />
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
      <KeptForm open={adding} onOpen={() => add(true)} onClose={() => add(false)}>
        {(close) => <NewBotDialog id={projectId} close={close} />}
      </KeptForm>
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

function useChanged(projectId: string, reload: () => Promise<void>) {
  const port = useDaemonPort();
  return async (row: BotRow) => {
    if (row.shared) return refreshSharedBots(projectId);
    await Promise.all([refreshBots(port, projectId), reload()]);
  };
}

type BotProps = Props & { scope?: Scope; audience?: Audience; list?: BotList };

function useSelection(rows: BotRow[]) {
  const { botKey, open, projectId } = useProjectSettings();
  const [chosen, set] = useState<BotRow>();
  const requested = rows.find((row) => row.key === botKey || (row.bot && !row.remote && botKey === 'own:' + row.id));
  if (requested && requested.key !== chosen?.key) set(requested);
  const current = requested ?? rows.find((row) => row.key === chosen?.key) ?? chosen;
  function back() {
    set(undefined);
    if (projectId) open(projectId, 'bots');
    const tab = document.querySelector<HTMLButtonElement>(
      '[aria-label="Project settings"] [role="tab"][aria-selected="true"]',
    );
    requestAnimationFrame(() => {
      if (document.activeElement === document.body && tab?.ariaSelected === 'true') tab.focus();
    });
  }
  return { current, select: set, back };
}

function useBotPage(props: BotProps) {
  const { project, directory, audience, waiting, access } = props;
  const { rows, origin, reload } = useBotRows(project.id, directory, audience);
  const selection = useSelection(rows);
  const [asked, ask] = useState<Asked>();
  const changed = useChanged(project.id, reload);
  const menu = { role: waiting ? ('unknown' as const) : access?.project.role, ask };
  const open = useOpenRow(project.id);
  const [sharing, share] = useState<ProjectBot>();
  return { ...selection, asked, ask, changed, menu, open, rows, origin, sharing, share };
}
type Page = ReturnType<typeof useBotPage>;
function Detail({ page, props, row }: { page: Page; props: BotProps; row: BotRow }) {
  const { origin, back, open, rows, menu, share, changed } = page;
  const access = props.access ?? props.scope ?? null;
  const coordinator = row.kind === 'coordinator';
  return (
    <>
      <BotHeading
        row={row}
        back={back}
        changed={() => changed(row)}
        showGeneral={coordinator ? props.showGeneral : undefined}
        open={() => {
          useProjectSettings.getState().close();
          open(row);
        }}
      >
        {coordinator ? <CoordinatorMenu {...menu} row={row} /> : <BotMenu {...menu} row={row} share={share} />}
      </BotHeading>
      {coordinator && row.bot ? (
        <CoordinatorSettings
          {...props}
          coordinator={row.bot}
          origin={origin}
          handsOut={rows.some((r) => r.kind === 'private')}
        />
      ) : (
        !row.blocked &&
        row.state !== 'missing' && (
          <BotDialogs
            {...props}
            access={access}
            origin={origin}
            asked={{ what: row.shared && access?.project.role !== 'owner' ? 'about' : 'edit', row }}
            close={back}
            changed={changed}
          />
        )
      )}
    </>
  );
}
function Bots(props: BotProps) {
  const page = useBotPage(props);
  const { current, rows, origin, select, share, sharing, asked, ask, changed, back } = page;
  const { project, waiting, list, access } = props;
  const isShared = !!(access || waiting);
  const shareable = rows.flatMap((row) => (row.kind === 'private' && row.bot ? [row.bot] : []));
  return (
    <div className="grid grid-cols-1 gap-5" data-testid="project-bots">
      {current ? (
        <Detail key={current.key} page={page} props={props} row={current} />
      ) : (
        <>
          <AddBot projectId={project.id} />
          <OtherBots
            projectName={project.name}
            rows={rows}
            incomplete={isShared && loadingShared(waiting, list)}
            open={select}
          >
            <MacBotsLink origin={origin} projectName={project.name} />
            {isShared && <SharedStatus waiting={waiting} list={list} />}
          </OtherBots>
          {access && rows.some((row) => row.kind === 'shared') && <SharedBotVoiceSetting access={access} />}
        </>
      )}
      {access && (!current || sharing) && (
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
        changed={(row) => {
          void changed(row);
          back();
        }}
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
  // An outage hides the shared rows, not a page with unsaved text.
  const scope = live ?? (work?.openProject && { account: work.account, project: work.openProject });
  return scope ? <SharedProjectBots {...props} scope={scope} list={list} /> : <Bots {...props} />;
}
