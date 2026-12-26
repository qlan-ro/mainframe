/**
 * Asks which project on another worker stands for the one here, before a bot
 * starts or is created there. Always mounted by WorkerHost, so the
 * question survives the surface that asked it.
 */
import { StateRow } from '@/features/shared/StateRow';
import { FieldMessage } from '@/components/ui/field-feedback';
import { workerInSentence } from '@/lib/daemon/local-target';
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
import { FadeLabel } from '@/components/ui/fade-label';
import { answerWorkerProject, createWorkerProject, runHere, useProjectQuestion, type Pending } from './choose-project';
import { workerApi, workerLabel } from './worker-client';

type Listing = { projects?: Project[]; error?: string };
type ListingRead = Listing & { retry: () => void };

function useWorkerProjects(workerId: string): ListingRead {
  const [listing, setListing] = useState<Listing>({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    workerApi(workerId)
      .then((api) => api.projects())
      .then(
        (all) => live && setListing({ projects: all.filter((p) => p.available !== false) }),
        (e: unknown) => live && setListing({ error: e instanceof Error ? e.message : 'It didn’t answer' }),
      );
    return () => {
      live = false;
    };
  }, [workerId, attempt]);
  const retry = () => {
    setListing({});
    setAttempt((n) => n + 1);
  };
  return { ...listing, retry };
}

interface ChoicesProps {
  question: Pending;
  listing: ListingRead;
  picked: string;
  pick: (id: string) => void;
}

function Choices({ question, listing: { projects, error, retry }, picked, pick }: ChoicesProps) {
  const label = workerLabel(question.workerId);
  const again = { onRetry: retry, testId: 'worker-projects-retry' };
  if (error)
    return (
      <StateRow
        state="failed"
        message={`Couldn’t load projects on ${workerInSentence(label)}`}
        reason={error}
        {...again}
      />
    );
  if (!projects)
    return <StateRow state="loading" message={`Loading projects on ${workerInSentence(label)}…`} {...again} />;
  if (!projects.length)
    return (
      <p role="status">
        {label} has no projects yet.{!question.otherwise && ' Add one there first.'}
      </p>
    );
  return (
    <RadioGroup
      value={picked}
      onValueChange={pick}
      aria-label={`Projects on ${workerInSentence(label)}`}
      className="gap-2"
    >
      {projects.map((p) => (
        <label key={p.id} className="flex min-w-0 items-center gap-2" data-testid={`placement-project-${p.id}`}>
          <RadioGroupItem value={p.id} />
          <FadeLabel>{p.name}</FadeLabel>
          <FadeLabel className="font-mono text-meta text-ink-secondary">{p.path}</FadeLabel>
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

/** The way on when none of the projects there is the right one. */
function useOtherwise(question: Pending) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { otherwise } = question;
  async function create() {
    setBusy(true);
    setError('');
    try {
      await createWorkerProject(question);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t create the project.');
      setBusy(false);
    }
  }
  const label =
    otherwise === 'create'
      ? `Create it on ${workerInSentence(workerLabel(question.workerId))}`
      : `Run it on ${workerInSentence(workerLabel(question.origin.workerId))}`;
  const run = () => (otherwise === 'create' ? void create() : runHere(question));
  return { choice: otherwise && { label, run }, busy, error };
}

function Actions({
  picked,
  empty,
  choice,
  busy,
}: { picked: string; empty: boolean } & ReturnType<typeof useOtherwise>) {
  return (
    <DialogFooter className="sm:flex-wrap">
      <Button
        variant="outline"
        disabled={busy}
        data-testid="placement-project-cancel"
        onClick={() => answerWorkerProject(undefined)}
      >
        Cancel
      </Button>
      {choice && (
        <Button
          variant={empty ? 'default' : 'outline'}
          busy={busy}
          className="min-w-0"
          data-testid="placement-project-otherwise"
          onClick={choice.run}
        >
          <FadeLabel>{choice.label}</FadeLabel>
        </Button>
      )}
      {!(empty && choice) && (
        <Button
          data-testid="placement-project-confirm"
          disabled={busy}
          disabledReason={picked ? undefined : 'Choose a project first'}
          onClick={() => answerWorkerProject(picked)}
        >
          Use this project
        </Button>
      )}
    </DialogFooter>
  );
}

function Question({ question }: { question: Pending }) {
  const [picked, setPicked] = useState('');
  const listing = useWorkerProjects(question.workerId);
  const otherwise = useOtherwise(question);
  const label = workerLabel(question.workerId);
  return (
    <Dialog open onOpenChange={(open) => !open && !otherwise.busy && answerWorkerProject(undefined)}>
      <DialogContent data-testid="placement-project-dialog" showCloseButton={!otherwise.busy}>
        <DialogHeader>
          <DialogTitle>
            Which project on {workerInSentence(label)} is {question.originName}?
          </DialogTitle>
          <DialogDescription>
            {question.missing && `The project chosen before is no longer on ${workerInSentence(label)}. `}
            The bot runs in that project on {workerInSentence(label)}. Nothing is copied from{' '}
            {workerInSentence(workerLabel(question.origin.workerId))}.
          </DialogDescription>
        </DialogHeader>
        <Choices question={question} listing={listing} picked={picked} pick={setPicked} />
        <FieldMessage error={otherwise.error} />
        <Actions picked={picked} empty={listing.projects?.length === 0} {...otherwise} />
      </DialogContent>
    </Dialog>
  );
}
