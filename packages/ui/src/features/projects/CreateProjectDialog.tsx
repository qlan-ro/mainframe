import { FieldMessage } from '@/components/ui/field-feedback';
import { useState, type FormEvent } from 'react';
import { Folder } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cloudConfigured } from '@/features/cloud/account';
import { JoinProject } from '@/features/cloud/JoinProject';
import { useDirectoryPicker } from '@/features/files/use-directory-picker';
import { useCreateProject } from './use-create-project';
import { WorkerSelect, useWorkerChoices } from './placement/WorkerSelect';

import { FadeLabel } from '@/components/ui/fade-label';
import { Suggestions, useSuggestions } from '@/components/ui/suggestions';
import { cloneStep } from '../session-moves/clone-project';
import { folderName, folderParent } from './folder-name';
import { shortPath } from '@/lib/files/short-path';
import { useHomeFolder } from './home-folder';
import { ProjectFolderList } from './ProjectFolderList';
import { RepositoryFields } from './RepositoryFields';
import { useProjectClone } from './use-project-clone';
import { useProjectDraft } from './use-project-draft';
import type { CloneProgress } from '@qlan-ro/mainframe-types';

function FolderMatch({ path, usedBy, home }: { path: string; usedBy?: string; home?: string }) {
  return (
    <>
      <FadeLabel className="max-w-1/2 shrink-0">{folderName(path)}</FadeLabel>
      <FadeLabel className="flex-1 text-meta text-muted-foreground">{shortPath(folderParent(path), home)}</FadeLabel>
      {usedBy && <FadeLabel className="max-w-2/5 shrink-0 text-meta text-muted-foreground">In {usedBy}</FadeLabel>}
    </>
  );
}

type FormProps = ReturnType<typeof useCreateProject> & { close: () => void; join: () => void };

interface ActionsProps {
  busy: boolean;
  /** While a repository is cloned, this ends the clone and keeps the form. */
  stop?: () => void;
  missing?: string;
  close: () => void;
  join: () => void;
}

function FormActions({ missing, busy, stop, close, join }: ActionsProps) {
  return (
    <DialogFooter>
      {cloudConfigured() && (
        <Button
          type="button"
          variant="outline"
          className="sm:mr-auto"
          data-testid="project-join-link"
          disabled={busy}
          onClick={join}
        >
          Join with a link…
        </Button>
      )}
      <Button
        type="button"
        data-testid="project-cancel"
        variant="outline"
        disabled={busy && !stop}
        onClick={stop ?? close}
      >
        Cancel
      </Button>
      <Button data-testid="project-create" type="submit" busy={busy} disabledReason={missing}>
        {stop ? 'Cloning…' : 'Create'}
      </Button>
    </DialogFooter>
  );
}

interface DraftProps {
  draft: ReturnType<typeof useProjectDraft>;
  home?: string;
  disabled: boolean;
}

function NameField({ draft, home, disabled }: DraftProps) {
  const { name, type, choose, asked, suggestions } = draft;
  const field = useSuggestions({
    items: asked ? suggestions.matches.slice(0, 5) : [],
    idOf: (path) => path,
    pick: choose,
  });
  return (
    <Label className="grid gap-2">
      Project name
      <Suggestions
        list={field.list}
        label="Matching folders"
        testIdOf={(_, i) => 'project-match-' + i}
        row={(path) => <FolderMatch path={path} home={home} usedBy={suggestions.projectOf(path)?.name} />}
      >
        <Input
          autoFocus
          data-testid="project-name"
          value={name}
          {...field.inputProps}
          onChange={(e) => {
            type(e.target.value);
            field.typed();
          }}
          disabled={disabled}
        />
      </Suggestions>
    </Label>
  );
}

function CloneRow({ folder, progress }: { folder: string; progress: CloneProgress }) {
  return (
    <p className="flex items-center gap-2 text-sm">
      <FadeLabel className="max-w-1/2 shrink-0">{folderName(folder)}</FadeLabel>
      <span role="status" className="text-muted-foreground tabular-nums">
        {cloneStep(progress)}
      </span>
    </p>
  );
}

function ProjectForm({ create, busy, error, close, join, done, workerId, chooseWorker, setBusy }: FormProps) {
  const draft = useProjectDraft(workerId);
  const { name, folders, cloning, repository } = draft;
  const clone = useProjectClone(workerId, setBusy, done);
  const home = useHomeFolder(workerId, true);
  const choices = useWorkerChoices();
  function switchWorker(id?: string) {
    if (!id || workerId === id) return;
    draft.setFolders([]);
    chooseWorker(id);
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (draft.missing || busy) return;
    if (!cloning) return void create(name.trim(), folders);
    const { url, folder } = repository;
    if (url) void clone.start({ url, folder: folder.trim(), name: name.trim() });
  }
  return (
    <form className="grid min-w-0 grid-cols-1 gap-4" onSubmit={submit}>
      <NameField draft={draft} home={home} disabled={busy} />
      {choices.length > 1 && (
        <WorkerSelect
          label="Runs on"
          choices={choices}
          testId="project-worker"
          value={workerId}
          onChange={switchWorker}
          disabled={busy}
        />
      )}
      <ProjectFolderList
        workerId={workerId}
        home={home}
        cloning={cloning}
        toggleClone={draft.toggleClone}
        folders={folders}
        change={draft.link}
        disabled={busy}
      >
        {clone.progress ? (
          <CloneRow folder={repository.folder} progress={clone.progress} />
        ) : (
          cloning && <RepositoryFields repository={repository} home={home} />
        )}
      </ProjectFolderList>
      {!cloning && <StartsIn folder={folders[0]} />}
      <FieldMessage error={clone.error || error} />
      <FormActions
        missing={draft.missing}
        busy={busy}
        stop={clone.progress ? clone.stop : undefined}
        close={close}
        join={join}
      />
    </form>
  );
}

function StartsIn({ folder }: { folder?: string }) {
  return (
    <p className="flex items-start gap-2 text-sm text-muted-foreground">
      <Folder aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span className="wrap-anywhere">
        {folder
          ? `Sessions start in ${folderName(folder)}, the first folder.`
          : 'Sessions start in a new folder in ~/Mainframe/Projects.'}
      </span>
    </p>
  );
}

export function CreateProjectDialog({ close }: { close: () => void }) {
  const project = useCreateProject(close);
  const [joining, setJoining] = useState(false);
  if (joining) return <JoinProject close={close} />;
  return (
    <Dialog open onOpenChange={(open) => !open && !project.busy && close()}>
      <DialogContent
        className="sm:max-w-md overflow-y-auto max-h-[85vh]"
        showCloseButton={false}
        onEscapeKeyDown={(event) => {
          // The folder picker opening on top takes a moment to claim the key.
          if (useDirectoryPicker.getState().pending) event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>Create project</DialogTitle>
          <DialogDescription>Type a name, or use the name of a folder or repository.</DialogDescription>
        </DialogHeader>
        <ProjectForm {...project} close={close} join={() => setJoining(true)} />
      </DialogContent>
    </Dialog>
  );
}
