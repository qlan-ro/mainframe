/**
 * Asks which project on another worker stands for the one here, before a bot
 * starts or is created there. Always mounted with the account menu, so the
 * question survives the surface that asked it.
 */
import { useEffect, useState } from 'react';
import type { Project } from '@qlan-ro/mainframe-types';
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
import { answerWorkerProject, useProjectQuestion, type ProjectQuestion } from './choose-project';
import { workerApi, workerLabel } from './worker-client';

type Listing = { projects?: Project[]; error?: string };

function useWorkerProjects(workerId: string): Listing {
  const [listing, setListing] = useState<Listing>({});
  useEffect(() => {
    let live = true;
    workerApi(workerId)
      .then((api) => api.projects())
      .then(
        (all) => live && setListing({ projects: all.filter((p) => p.available !== false) }),
        (e: unknown) => live && setListing({ error: e instanceof Error ? e.message : 'Couldn’t load projects.' }),
      );
    return () => {
      live = false;
    };
  }, [workerId]);
  return listing;
}

function Choices({
  question,
  picked,
  pick,
}: {
  question: ProjectQuestion;
  picked: string;
  pick: (id: string) => void;
}) {
  const label = workerLabel(question.workerId);
  const { projects, error } = useWorkerProjects(question.workerId);
  if (error)
    return (
      <p role="alert" className="text-sm text-destructive">
        {error}
      </p>
    );
  if (!projects) return <p role="status">Loading projects on {label}…</p>;
  if (!projects.length) return <p role="status">{label} has no projects yet. Add one there first.</p>;
  return (
    <RadioGroup value={picked} onValueChange={pick} aria-label={`Projects on ${label}`} className="gap-2">
      {projects.map((p) => (
        <label key={p.id} className="flex min-w-0 items-center gap-2" data-testid={`placement-project-${p.id}`}>
          <RadioGroupItem value={p.id} />
          <span className="min-w-0 truncate">{p.name}</span>
          <code className="min-w-0 truncate font-mono text-meta text-ink-secondary">{p.path}</code>
        </label>
      ))}
    </RadioGroup>
  );
}

export function WorkerProjectDialog() {
  const question = useProjectQuestion((s) => s.pending);
  if (!question) return null;
  const key = JSON.stringify([
    question.workerId,
    question.origin.workerId,
    question.origin.projectId,
    question.missing,
  ]);
  return <Question key={key} question={question} />;
}

function Question({ question }: { question: ProjectQuestion }) {
  const [picked, setPicked] = useState('');
  const label = workerLabel(question.workerId);
  return (
    <Dialog open onOpenChange={(open) => !open && answerWorkerProject(undefined)}>
      <DialogContent data-testid="placement-project-dialog">
        <DialogHeader>
          <DialogTitle>
            Which project on {label} is {question.originName}?
          </DialogTitle>
          <DialogDescription>
            {question.missing && `The project chosen before is no longer on ${label}. `}
            The bot runs in that project on {label}. Nothing is copied from {workerLabel(question.origin.workerId)}.
          </DialogDescription>
        </DialogHeader>
        <Choices question={question} picked={picked} pick={setPicked} />
        <DialogFooter>
          <Button
            variant="secondary"
            data-testid="placement-project-cancel"
            onClick={() => answerWorkerProject(undefined)}
          >
            Cancel
          </Button>
          <Button
            data-testid="placement-project-confirm"
            disabled={!picked}
            onClick={() => answerWorkerProject(picked)}
          >
            Use this project
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
