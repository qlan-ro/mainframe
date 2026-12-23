import { BotPlacement } from './placement/BotPlacement';
import { LocalInstructions } from './LocalInstructions';
import { PrivateMemory, memoryKey } from './PrivateMemory';
import { TeamInstructions } from '../cloud/TeamInstructions';
import { useProjectKnowledge } from '../cloud/project-knowledge';
import { useSharedWork } from '../cloud/workspace';
import { People } from '../cloud/SharedWork';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { reloadProjects } from '@/store/projects';
import type { Project, BotDirectory } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogHeader } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { getProjectFolders, setProjectFolders } from '@/lib/api/projects';
import { useDaemonPort } from '../sessions/runtime/daemon-port-context';
import { useProjectSettings } from './project-settings-store';
import { FolderLinks } from './CreateProjectDialog';

const Workers = lazy(async () => ({ default: (await import('../project-workers')).ProjectWorkers }));
const SharedBotSettings = lazy(async () => ({ default: (await import('../shared-bots')).SharedBotSettings }));
const Templates = lazy(async () => ({ default: (await import('../bot-templates')).BotTemplates }));

function useFolders({ projectId, close }: { projectId: string; close: () => void }) {
  const port = useDaemonPort();
  const [paths, change] = useState<string[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void getProjectFolders(port, projectId).then(
      (result) => {
        if (active) change(result);
      },
      () => {
        if (active) setError('Couldn’t load folders.');
      },
    );
    return () => {
      active = false;
    };
  }, [port, projectId]);
  async function save() {
    if (!paths || busy) return;
    setBusy(true);
    try {
      await setProjectFolders(port, projectId, paths);
      await reloadProjects(port);
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t save folders.');
      setBusy(false);
    }
  }
  return { paths, change, busy, error, save };
}

function Folders({ projectId, close }: { projectId: string; close: () => void }) {
  const { paths, change, busy, error, save } = useFolders({ projectId, close });
  return (
    <div className="grid gap-3 pt-2">
      {paths ? (
        <FolderLinks folders={paths} change={change} disabled={busy} />
      ) : (
        !error && <span role="status">Loading folders…</span>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <p className="text-sm text-muted-foreground">Detaching a folder leaves its files in place.</p>
      <Button
        className="justify-self-end"
        disabled={!paths || busy}
        data-testid="save-folders"
        onClick={() => void save()}
      >
        Save folders
      </Button>
    </div>
  );
}

/** The header and the lists of a project's page open it through `useProjectSettings`. */
export function ProjectSettings({ project, directory }: { project: Project; directory: BotDirectory }) {
  const work = useSharedWork(project.id);
  const access = useProjectKnowledge(work);
  const key = memoryKey(work?.account.profile.id ?? null, project.id);
  const { projectId, close } = useProjectSettings();
  useEffect(() => close, [close]);
  const opener = useRef<Element>(null);
  return (
    <Dialog key={project.id} open={projectId === project.id} onOpenChange={(next) => !next && close()}>
      <DialogContent
        className="sm:max-w-xl"
        onOpenAutoFocus={() => {
          opener.current = document.activeElement;
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (opener.current instanceof HTMLElement) opener.current.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Project settings</DialogTitle>
          <DialogDescription className="sr-only">Manage instructions and folders for this project.</DialogDescription>
        </DialogHeader>
        <SettingsBody project={project} directory={directory} access={access} storageKey={key} close={close} />
      </DialogContent>
    </Dialog>
  );
}

function SettingsTabs({ shared }: { shared: boolean }) {
  return (
    <TabsList className="max-w-full justify-start overflow-x-auto">
      {(
        [
          ['instructions', 'project-instructions', 'Instructions'],
          ['folders', 'project-folders', 'Folders'],
          ['people', 'project-people', 'People'],
          ...(shared ? [['workers', 'project-workers-tab', 'Workers'] as const] : []),
          ['bots', 'project-templates', 'Bots'],
          ['memory', 'project-private-memory', 'Private memory'],
        ] as const
      ).map(([value, testId, label]) => (
        <TabsTrigger className="flex-none" key={value} value={value} data-testid={testId}>
          {label}
        </TabsTrigger>
      ))}
    </TabsList>
  );
}

function BotPreferences({
  project,
  directory,
  close,
}: {
  project: Project;
  directory: BotDirectory;
  close: () => void;
}) {
  const work = useSharedWork(project.id);
  const port = useDaemonPort();
  return (
    <TabsContent value="bots" className="max-h-[60vh] space-y-4 overflow-y-auto">
      <BotPlacement projectId={project.id} projectName={project.name} directory={directory} />
      <LocalInstructions projectId={project.id} directory={directory} close={close} personal />
      {work?.project && (
        <Suspense fallback={<p role="status">Loading templates…</p>}>
          <SharedBotSettings key={'shared:' + work.project.membershipId} localId={project.id} />
          <Templates
            key={work.project.membershipId}
            project={work.project}
            transport={work.account.transport}
            directory={directory}
            localId={project.id}
            port={port}
          />
        </Suspense>
      )}
    </TabsContent>
  );
}

function SettingsBody({
  project,
  directory,
  access,
  storageKey,
  close,
}: {
  project: Project;
  directory: BotDirectory;
  access: ReturnType<typeof useProjectKnowledge>;
  storageKey: string;
  close: () => void;
}) {
  const [tab, select] = useState(() => useProjectSettings.getState().tab ?? 'instructions');
  const scope = JSON.stringify([storageKey, access?.project.membershipId]);
  return (
    <Tabs value={tab === 'workers' && !access ? 'people' : tab} onValueChange={select}>
      <SettingsTabs shared={!!access} />
      {access && (
        <TabsContent key={scope + 'workers'} value="workers" className="max-h-[60vh] overflow-y-auto">
          <Suspense fallback={<p role="status">Loading workers…</p>}>
            <Workers project={access.project} transport={access.account.transport} />
          </Suspense>
        </TabsContent>
      )}
      <TabsContent key={scope + 'memory'} value="memory">
        <PrivateMemory storageKey={storageKey} close={close} />
      </TabsContent>
      <BotPreferences key={scope} project={project} directory={directory} close={close} />
      <TabsContent value="people" className="max-h-[60vh] overflow-y-auto">
        <People key={storageKey} local={project} />
      </TabsContent>
      <TabsContent
        forceMount
        className="data-[state=inactive]:hidden"
        key={scope + 'instructions'}
        value="instructions"
      >
        {access ? (
          access.value ? (
            <TeamInstructions access={{ ...access, value: access.value }} close={close} />
          ) : (
            <p role="status">{access.failed ? 'Couldn’t load shared instructions.' : 'Loading instructions…'}</p>
          )
        ) : (
          <LocalInstructions projectId={project.id} directory={directory} close={close} />
        )}
      </TabsContent>
      <TabsContent forceMount className="data-[state=inactive]:hidden" key={scope + 'folders'} value="folders">
        {project.kind === 'named' ? (
          <Folders projectId={project.id} close={close} />
        ) : (
          <div className="space-y-2 py-2">
            <p className="text-sm font-medium">Project folder</p>
            <p className="break-all font-mono text-sm text-muted-foreground">{project.path}</p>
          </div>
        )}
      </TabsContent>
    </Tabs>
  );
}
