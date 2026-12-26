import { StateRow } from '@/features/shared/StateRow';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ArrowLeftIcon } from 'lucide-react';
import type { Project } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { FadeLabel } from '@/components/ui/fade-label';
import { cloudConfigured, useNotesOwner } from '../../cloud/account';
import { useProjectKnowledge } from '../../cloud/project-knowledge';
import { People } from '../../cloud/SharedWork';
import { useSharedWork } from '../../cloud/workspace';
import { useBotDirectory } from '../bot-directory';
import { memoryKey } from '../PrivateMemory';
import { useProjectSettings, type SettingsTab } from '../project-settings-store';
import { useSharedAs } from '../shared-copy';
import { BotsTab } from './BotsTab';
import { GeneralTab } from './GeneralTab';
import { navigate } from './use-bot-navigation';
import { TabActionSlot } from './tab-action';
import { useWaiting } from './use-waiting';

const Workers = lazy(async () => ({ default: (await import('../../project-workers')).ProjectWorkers }));

const TABS: [SettingsTab, string][] = [
  ['general', 'General'],
  ['members', 'Members'],
  ['workers', 'Workers'],
  ['bots', 'Bots'],
];

interface TabLineProps {
  tabs: [SettingsTab, string][];
  slot: (element: HTMLElement | null) => void;
}

/** The tabs this project has, and the one to show for `asked`. */
function useTabs(projectId: string, asked: SettingsTab) {
  const shared = !!useSharedAs(projectId);
  const waiting = useWaiting(projectId);
  const members = cloudConfigured() || !!waiting;
  const tabs = TABS.filter(([tab]) => (tab === 'workers' ? shared : tab !== 'members' || members));
  if (tabs.some(([tab]) => tab === asked)) return { tabs, tab: asked };
  return { tabs, tab: asked === 'workers' && members ? ('members' as const) : ('general' as const) };
}

function TabLine({ tabs, slot }: TabLineProps) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b">
      <TabsList variant="line" className="group-data-horizontal/tabs:border-b-0">
        {tabs.map(([tab, label]) => (
          <TabsTrigger key={tab} value={tab} className="flex-none px-3" data-testid={`project-settings-${tab}`}>
            {label}
          </TabsTrigger>
        ))}
      </TabsList>
      <div ref={slot} className="ml-auto flex items-center gap-2 empty:hidden" />
    </div>
  );
}

function RefreshError({ retry }: { retry: () => void }) {
  return (
    <div className="mb-4">
      <StateRow
        state="failed"
        message="Couldn’t refresh this project’s bots"
        reason="Mainframe didn’t answer"
        onRetry={retry}
        testId="project-settings-retry"
      />
    </div>
  );
}

function Panels({ project, showGeneral }: { project: Project; showGeneral: () => void }) {
  const work = useSharedWork(project.id);
  const access = useProjectKnowledge(work);
  const sharedAs = useSharedAs(project.id);
  const { data: directory, error, reload } = useBotDirectory(project.id);
  const waiting = useWaiting(project.id);
  const memory = memoryKey(useNotesOwner(), project.id);
  const scope = JSON.stringify([memory, work?.openProject?.membershipId]);
  if (!directory) return null;
  const shared = { project, directory, access, waiting, reload };
  return (
    <>
      {error && <RefreshError retry={reload} />}
      <TabsContent key={`${scope}general`} value="general">
        <GeneralTab {...shared} />
      </TabsContent>
      <TabsContent value="members">
        <People
          key={`${work?.account.profile.id}:${project.id}`}
          local={project}
          instructions={directory.projectInstructions}
        />
      </TabsContent>
      {sharedAs && (
        <TabsContent key={`${scope}workers`} value="workers">
          <Suspense fallback={<StateRow state="loading" message="Loading workers…" onRetry={null} />}>
            <Workers project={sharedAs.project} transport={sharedAs.account.transport} />
          </Suspense>
        </TabsContent>
      )}
      <TabsContent key={`${scope}bots`} value="bots">
        <BotsTab {...shared} memoryKey={memory} showGeneral={showGeneral} />
      </TabsContent>
    </>
  );
}

/** Moves the focus into the page, unless a part of it took it already, and gives it back on close. */
function usePageFocus() {
  const [opener] = useState(() => document.activeElement);
  const page = useRef<HTMLElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!page.current?.contains(document.activeElement)) back.current?.focus();
    return () => {
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, [opener]);
  return { page, back };
}

/** Project settings, shown over the project's Home while its conversation stays mounted. */
export function ProjectSettingsPage({ project }: { project: Project }) {
  const asked = useProjectSettings((s) => s.tab);
  const { open, close } = useProjectSettings.getState();
  const { tabs, tab } = useTabs(project.id, asked);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const { page, back } = usePageFocus();
  return (
    <section
      ref={page}
      aria-label="Project settings"
      data-testid="project-settings-page"
      className="min-h-0 min-w-0 flex-1 overflow-y-auto"
    >
      <div className="mx-auto w-full max-w-3xl px-6 pt-5 pb-8">
        <Button
          ref={back}
          variant="ghost"
          size="xs"
          className="-ml-2 max-w-full text-muted-foreground"
          data-testid="project-settings-back"
          onClick={() => navigate(() => close())}
        >
          <ArrowLeftIcon />
          <FadeLabel>{project.name}</FadeLabel>
        </Button>
        <h1 className="mt-1 mb-4 text-lg font-semibold text-foreground">Project settings</h1>
        <Tabs
          className="gap-0"
          value={tab}
          onValueChange={(next) => navigate(() => open(project.id, next as SettingsTab))}
        >
          <TabLine tabs={tabs} slot={setSlot} />
          <TabActionSlot value={slot}>
            <Panels project={project} showGeneral={() => open(project.id, 'general')} />
          </TabActionSlot>
        </Tabs>
      </div>
    </section>
  );
}
