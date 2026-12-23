import type { CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { cloudConfigured } from '../cloud/account';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { FadeLabel } from '@/components/ui/fade-label';
import { ownedChoice, type EditDraft, type SetupDraft } from './draft';
import type { Owned } from './owned-projects';
import { RadioOption } from './RadioOption';
import { UnfinishedSetups } from './UnfinishedSetups';
import { WizardPage } from './WizardPage';

function ProjectChoice({
  projects,
  picked,
  pick,
}: {
  projects: CloudProject[];
  picked: string;
  pick: (id: string) => void;
}) {
  const repeated = (name: string) => projects.filter((p) => p.name === name).length > 1;
  return (
    <RadioGroup
      value={picked}
      onValueChange={pick}
      aria-label="Cloud project"
      className="max-h-48 gap-2 overflow-y-auto py-1 pl-6.5"
    >
      {projects.map((p) => (
        <label key={p.id} className="flex min-w-0 items-center gap-2" data-testid={`worker-setup-project-${p.id}`}>
          <RadioGroupItem value={p.membershipId} />
          <FadeLabel>{p.name}</FadeLabel>
          {repeated(p.name) && <code className="shrink-0 font-mono text-meta text-ink-secondary">{p.id}</code>}
        </label>
      ))}
    </RadioGroup>
  );
}

interface Props {
  draft: SetupDraft;
  edit: EditDraft;
  owned?: Owned;
  lost: boolean;
  next: () => void;
}

export function AccessPage({ draft, edit, owned, lost, next }: Props) {
  const project = draft.access === 'project';
  return (
    <WizardPage
      title="Add worker"
      description="A worker runs your sessions. Choose who can use it."
      next={{ label: 'Continue', disabled: project ? !ownedChoice(draft, owned) : !draft.access, run: next }}
    >
      <UnfinishedSetups />
      <div className="grid min-w-0 gap-3">
        <RadioGroup
          value={draft.access ?? ''}
          onValueChange={(value) => edit({ access: value as SetupDraft['access'] })}
          aria-label="Who can use it"
        >
          <RadioOption
            value="personal"
            testId="worker-setup-personal"
            title="Personal worker"
            hint="Only you, in any project. Uses your provider accounts."
          />
          {cloudConfigured() && (
            <RadioOption
              value="project"
              testId="worker-setup-project"
              title="Project worker"
              disabled={!owned}
              hint={owned ? 'For a Cloud project you own.' : 'Available to owners of Cloud projects.'}
            />
          )}
        </RadioGroup>
        {project && owned && (
          <ProjectChoice
            projects={owned.projects}
            picked={draft.membershipId}
            pick={(membershipId) => edit({ membershipId })}
          />
        )}
      </div>
      {lost && (
        <p role="alert" className="text-sm text-fail">
          Your access to that project changed or couldn’t be confirmed. Choose again.
        </p>
      )}
    </WizardPage>
  );
}
