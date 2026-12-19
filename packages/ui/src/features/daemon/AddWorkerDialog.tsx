/**
 * First step of Add worker for owners of Cloud projects: a personal worker
 * (SSH or URL pairing) or a project worker registered by public ID.
 */
import { useEffect, useState, type ReactNode } from 'react';
import type { CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { createCloudWorkersApi, type CloudWorkersApi } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { mfToast } from '@/lib/toast';
import { useCloudAccount, type Account } from '../cloud/account';
import { useSharedWork } from '../cloud/workspace';
import { RegisterWorker } from '../project-workers/RegisterWorker';

type Owned = { account: Account; projects: CloudProject[] };
type Choice = { account: Account; project: CloudProject; api: CloudWorkersApi };
type Kind = 'personal' | 'project';

/** Cloud projects the signed-in member owns right now; undefined while signed out, unverified or owning none. */
export function useOwnedProjects(): Owned | undefined {
  const work = useSharedWork();
  const projects = work?.snapshot?.projects.filter((p) => p.role === 'owner') ?? [];
  return work && projects.length ? { account: work.account, projects } : undefined;
}

function Option({
  value,
  title,
  hint,
  disabled,
}: {
  value: string;
  title: ReactNode;
  hint: string;
  disabled?: boolean;
}) {
  return (
    <label className="flex min-w-0 items-start gap-2.5 has-disabled:opacity-60" data-testid={`add-worker-${value}`}>
      <RadioGroupItem value={value} disabled={disabled} className="mt-0.5" />
      <span className="grid min-w-0 gap-0.5">
        <span className="min-w-0 truncate font-medium">{title}</span>
        <span className="text-meta text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
}

function ProjectChoice({
  projects,
  picked,
  pick,
}: {
  projects: CloudProject[];
  picked: string;
  pick: (id: string) => void;
}) {
  return (
    <RadioGroup value={picked} onValueChange={pick} aria-label="Cloud project" className="gap-2 pl-6.5">
      {projects.map((p) => (
        <label key={p.id} className="flex min-w-0 items-center gap-2" data-testid={`add-worker-project-${p.id}`}>
          <RadioGroupItem value={p.id} />
          <span className="min-w-0 truncate">{p.name}</span>
          <code className="min-w-0 truncate font-mono text-meta text-ink-secondary">{p.id}</code>
        </label>
      ))}
    </RadioGroup>
  );
}

interface KindStepProps {
  projects: CloudProject[];
  lost: boolean;
  close: () => void;
  onPersonal: () => void;
  onProject: (project: CloudProject) => void;
}

function KindStep({ projects, lost, close, onPersonal, onProject }: KindStepProps) {
  const [kind, setKind] = useState<Kind>();
  const [picked, setPicked] = useState('');
  const project = kind === 'project' ? projects.find((p) => p.id === picked) : undefined;
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent data-testid="add-worker-dialog">
        <DialogHeader>
          <DialogTitle>Add worker</DialogTitle>
          <DialogDescription>Choose who can use it.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (kind === 'personal') onPersonal();
            else if (project) onProject(project);
          }}
        >
          <RadioGroup value={kind ?? ''} onValueChange={(v) => setKind(v as Kind)} aria-label="Who can use it">
            <Option
              value="personal"
              title="Personal worker"
              hint="Only you, in any project. Uses your provider accounts."
            />
            <Option
              value="project"
              title="Project worker"
              disabled={!projects.length}
              hint={
                projects.length
                  ? 'Members of a Cloud project you own. Registers a server that’s already set up by its public ID. Nothing is installed.'
                  : 'Available to owners of Cloud projects'
              }
            />
          </RadioGroup>
          {kind === 'project' && projects.length > 0 && (
            <ProjectChoice projects={projects} picked={picked} pick={setPicked} />
          )}
          {lost && (
            <p role="alert" className="text-sm text-fail">
              Your access to that project changed or couldn’t be confirmed. Choose again.
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" disabled={kind !== 'personal' && !project} data-testid="add-worker-continue">
              Continue
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** A registration continues only for the same account, project and owner membership it started with. */
function stillOwned(choice: Choice, owned: Owned | undefined) {
  return (
    owned?.account === choice.account &&
    owned.projects.some((p) => p.id === choice.project.id && p.membershipId === choice.project.membershipId)
  );
}

export function AddWorkerDialog({ close, onPersonal }: { close: () => void; onPersonal: () => void }) {
  const account = useCloudAccount((s) => s.account);
  const owned = useOwnedProjects();
  const [choice, setChoice] = useState<Choice>();
  const [lost, setLost] = useState(false);
  useEffect(() => {
    if (!account) close();
  }, [account, close]);
  if (choice && !stillOwned(choice, owned)) {
    setChoice(undefined);
    setLost(true);
  }
  if (!account) return null;
  if (choice)
    return (
      <RegisterWorker
        key={choice.project.membershipId}
        api={choice.api}
        projectName={choice.project.name}
        onClose={close}
        onRegistered={() => {
          mfToast.success('Worker registered with ' + choice.project.name);
          close();
        }}
      />
    );
  return (
    <KindStep
      projects={owned?.projects ?? []}
      lost={lost}
      close={close}
      onPersonal={onPersonal}
      onProject={(project) => {
        if (!owned) return;
        setLost(false);
        setChoice({ account: owned.account, project, api: createCloudWorkersApi(owned.account.transport, project.id) });
      }}
    />
  );
}
