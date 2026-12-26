import { ProviderChoices } from './ProvidersPage';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup } from '@/components/ui/radio-group';
import { useOpenExternal } from '../chat/links/use-open-link';
import { serverReady, type EditDraft, type SetupDraft } from './draft';
import { RadioOption } from './RadioOption';
import { showPairByUrl } from './view';
import { WizardPage } from './WizardPage';

type Fields = { draft: SetupDraft; edit: EditDraft };

function Login({ draft, edit }: Fields) {
  const project = draft.access === 'project';
  return (
    <div className="grid gap-2">
      <Label htmlFor="worker-setup-target">{project ? 'SSH login' : 'SSH login or HTTPS address'}</Label>
      <Input
        id="worker-setup-target"
        autoFocus
        autoComplete="off"
        spellCheck={false}
        value={draft.target}
        onChange={(event) => edit({ target: event.target.value })}
        placeholder={project ? 'alex@studio or an SSH alias' : 'alex@studio or https://worker.example'}
        aria-describedby="worker-setup-target-hint"
      />
      <p id="worker-setup-target-hint" className="text-meta text-muted-foreground">
        {project
          ? 'A Linux server only you sign in to. Anyone else with a login there could reach this worker.'
          : 'Use an SSH key to install, or a pairing code to connect by address.'}
      </p>
    </div>
  );
}

function Name({ draft, edit }: Fields) {
  return (
    <div className="grid gap-2">
      <Label htmlFor="worker-setup-name">{draft.access === 'project' ? 'Worker name' : 'Worker name (optional)'}</Label>
      <Input
        id="worker-setup-name"
        value={draft.name}
        maxLength={64}
        onChange={(event) => edit({ name: event.target.value })}
        placeholder="Studio"
      />
    </div>
  );
}

const PREPARE_A_SERVER = 'https://github.com/qlan-ro/mainframe/blob/main/docs/projects/WORKERS.md';

function PublicId({ draft, edit }: Fields) {
  const openExternal = useOpenExternal();
  return (
    <div className="grid gap-2">
      <Label htmlFor="worker-setup-public">Public worker ID</Label>
      <Input
        id="worker-setup-public"
        autoComplete="off"
        spellCheck={false}
        value={draft.publicId}
        placeholder="shop-server"
        onChange={(event) => edit({ publicId: event.target.value })}
        aria-describedby="worker-setup-public-hint"
      />
      <p id="worker-setup-public-hint" className="text-meta text-muted-foreground">
        The name you agreed on with whoever prepares the server. It isn’t a password.{' '}
        <Button
          type="button"
          variant="link"
          className="h-auto p-0 text-meta"
          onClick={() => openExternal(PREPARE_A_SERVER)}
          data-testid="worker-setup-prepare-help"
        >
          How to prepare a server
        </Button>
      </p>
    </div>
  );
}

function PreparedServer({ draft, edit }: Fields) {
  return (
    <>
      <PublicId draft={draft} edit={edit} />
      <Name draft={draft} edit={edit} />
      <div className="grid gap-1">
        <Label className="flex items-center gap-2" htmlFor="worker-setup-wide">
          <Checkbox
            id="worker-setup-wide"
            checked={draft.projectWide}
            onCheckedChange={(checked) => edit({ projectWide: checked === true })}
            aria-describedby="worker-setup-audience"
          />
          Give current and future project members access
        </Label>
        <p id="worker-setup-audience" className="text-meta text-muted-foreground">
          {draft.projectWide
            ? 'Each member gets a private workspace. Runs use the worker’s provider accounts.'
            : 'Only you can run work here until you allow others in the Workers tab.'}
        </p>
      </div>
    </>
  );
}

function ServerKind({ draft, edit }: Fields) {
  return (
    <RadioGroup
      value={draft.via}
      onValueChange={(via) => edit({ via: via as SetupDraft['via'] })}
      aria-label="How it’s set up"
    >
      <RadioOption
        value="ssh"
        testId="worker-setup-via-ssh"
        title="Set up a server over SSH"
        hint="Mainframe installs the worker. Only you can run work on it. To finish, the server needs an HTTPS proxy that forwards the worker’s address to it. Whoever runs your Mainframe Cloud sets up the address."
      />
      <RadioOption
        value="prepared"
        testId="worker-setup-via-prepared"
        title="Use a server that’s already set up"
        hint="Adds it by its public worker ID. Nothing is installed."
      />
    </RadioGroup>
  );
}

interface Props extends Fields {
  projectName?: string;
  /** The desktop app can install over SSH. A browser can only register. */
  ssh: boolean;
  back?: () => void;
  next: () => void;
}

export function ServerPage({ draft, edit, projectName, ssh, back, next }: Props) {
  const project = draft.access === 'project';
  const url = !project && /^https:\/\//i.test(draft.target.trim());
  const install = !project && !url;
  const prepared = project && draft.via === 'prepared';
  return (
    <WizardPage
      title={project ? `Add worker to ${projectName}` : 'Add personal worker'}
      description={
        project ? 'Choose the server this project’s work runs on.' : 'Connect this Mac to a server only you use.'
      }
      back={back}
      next={{
        label: prepared ? 'Add worker' : install ? 'Set up worker' : 'Continue',
        disabled: !serverReady(draft) || (install && !Object.values(draft.providers).some(Boolean)),
        run: url ? () => showPairByUrl(draft.target.trim()) : next,
      }}
    >
      {project && ssh && <ServerKind draft={draft} edit={edit} />}
      {prepared ? (
        <PreparedServer draft={draft} edit={edit} />
      ) : (
        <>
          <Login draft={draft} edit={edit} />
          {!url && <Name draft={draft} edit={edit} />}
          {install && (
            <>
              <p className="text-meta text-muted-foreground">Choose what to install. You’ll sign in during setup.</p>
              <ProviderChoices draft={draft} edit={edit} />
            </>
          )}
        </>
      )}
    </WizardPage>
  );
}
