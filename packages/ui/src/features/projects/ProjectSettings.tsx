import { useSharedWork } from '../cloud/workspace';
import { People } from '../cloud/SharedWork';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Settings2 } from 'lucide-react';
import { reloadProjects } from '@/store/projects';
import type { Project, BotDirectory } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogHeader,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { getProjectFolders, setProjectFolders } from '@/lib/api/projects';
import { useDaemonPort } from '../sessions/runtime/daemon-port-context';
import { saveInstructions } from './bot-directory';
import { FolderLinks } from './CreateProjectDialog';

const Templates = lazy(async () => ({ default: (await import('../bot-templates')).BotTemplates }));

interface Props {
  projectId: string;
  directory: BotDirectory;
}

function Instructions({ projectId, directory, close }: { close: () => void } & Props) {
  const port = useDaemonPort();
  const [revision] = useState(directory.revision);
  const [project, setProject] = useState(directory.projectInstructions);
  const [personal, setPersonal] = useState(directory.myInstructions);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save() {
    if (busy) return;
    setBusy(true);
    try {
      await saveInstructions(port, projectId, { revision, projectInstructions: project, myInstructions: personal });
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t save instructions.');
      setBusy(false);
    }
  }
  return (
    <div className="grid gap-4 pt-2">
      <Label className="grid gap-2">
        Project instructions
        <Textarea
          data-testid="project-instructions-input"
          disabled={busy}
          value={project}
          onChange={(e) => setProject(e.target.value)}
          className="min-h-28"
        />
      </Label>
      <Label className="grid gap-2">
        My instructions
        <Textarea
          data-testid="personal-instructions-input"
          disabled={busy}
          value={personal}
          onChange={(e) => setPersonal(e.target.value)}
        />
      </Label>
      <p className="text-sm text-muted-foreground">
        Only your coordinator sees your personal instructions. Changes apply on the next turn.
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button className="justify-self-end" data-testid="save-instructions" disabled={busy} onClick={() => void save()}>
        Save instructions
      </Button>
    </div>
  );
}

function Folders({ projectId, close }: { projectId: string; close: () => void }) {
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

export function ProjectSettings({ project, directory }: { project: Project; directory: BotDirectory }) {
  const work = useSharedWork(project.id);
  const port = useDaemonPort();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="Project settings" data-testid="project-settings">
          <Settings2 />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Project settings</DialogTitle>
          <DialogDescription className="sr-only">Manage instructions and folders for this project.</DialogDescription>
        </DialogHeader>
        <Tabs defaultValue="instructions">
          <TabsList>
            <TabsTrigger value="instructions" data-testid="project-instructions">
              Instructions
            </TabsTrigger>
            <TabsTrigger value="folders" data-testid="project-folders">
              Folders
            </TabsTrigger>
            <TabsTrigger value="people" data-testid="project-people">
              People
            </TabsTrigger>
            {work?.project && (
              <TabsTrigger value="bots" data-testid="project-templates">
                Bots
              </TabsTrigger>
            )}
          </TabsList>
          {work?.project && (
            <TabsContent value="bots" className="max-h-[60vh] overflow-y-auto">
              <Suspense fallback={<p role="status">Loading templates…</p>}>
                <Templates
                  key={work.project.membershipId}
                  project={work.project}
                  transport={work.account.transport}
                  directory={directory}
                  localId={project.id}
                  port={port}
                />
              </Suspense>
            </TabsContent>
          )}
          <TabsContent value="people" className="max-h-[60vh] overflow-y-auto">
            <People local={project} />
          </TabsContent>
          <TabsContent forceMount className="data-[state=inactive]:hidden" value="instructions">
            <Instructions projectId={project.id} directory={directory} close={close} />
          </TabsContent>
          <TabsContent forceMount className="data-[state=inactive]:hidden" value="folders">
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
      </DialogContent>
    </Dialog>
  );
}
