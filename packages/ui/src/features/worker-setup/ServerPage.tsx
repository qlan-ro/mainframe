import { Check } from 'lucide-react';
import { FieldMessage, useFieldFeedback } from '@/components/ui/field-feedback';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { defaultName, hasProvider, isAddress, serverReady, type EditDraft, type SetupDraft } from './draft';
import { PairingCode, useInlinePairing } from './InlinePairing';
import type { Owned } from './owned-projects';
import { MemberAccess, PublicId, ServerKind } from './PreparedServer';
import { ProviderChoices } from './ProviderChoices';
import { WhoCanUse } from './WhoCanUse';
import { WizardPage } from './WizardPage';

type Pairing = ReturnType<typeof useInlinePairing>;
interface Props {
  draft: SetupDraft;
  edit: EditDraft;
  owned?: Owned;
  /** The desktop app can install over SSH. A browser can only register or pair. */
  ssh: boolean;
  /** The chosen project can no longer be used. */
  lost: boolean;
  next: () => void;
}

function serverHint({ draft, ssh, verified }: { draft: SetupDraft; ssh: boolean; verified: boolean }) {
  if (draft.access === 'project')
    return isAddress(draft)
      ? 'A project’s worker needs an SSH login. An address pairs a worker only you can use.'
      : 'An SSH login to a Linux server only you sign in to. Anyone else with a login there could reach this worker.';
  if (verified) return 'It answered. It runs Mainframe already, so there is nothing to install.';
  return ssh
    ? 'An SSH login, or the https:// address of a computer that already runs Mainframe.'
    : 'The https:// address of a computer that already runs Mainframe.';
}

const VERIFIED = 'pointer-events-none absolute right-2.5 bottom-2 size-4 text-success';

function Server({ draft, edit, ssh, pairing }: Pick<Props, 'draft' | 'edit' | 'ssh'> & { pairing: Pairing }) {
  const { attributes, feedback } = useFieldFeedback({
    help: serverHint({ draft, ssh, verified: pairing.verified }),
    error: (!pairing.verified && pairing.error) || undefined,
  });
  return (
    <div className="grid gap-2">
      <Label htmlFor="worker-setup-target">Server</Label>
      <div className="relative">
        <Input
          id="worker-setup-target"
          autoFocus
          autoComplete="off"
          spellCheck={false}
          value={draft.target}
          data-testid="worker-setup-target"
          disabled={pairing.busy}
          onChange={(event) => {
            pairing.reset();
            edit({ target: event.target.value });
          }}
          placeholder={ssh ? 'alex@studio' : 'https://worker.example'}
          {...attributes}
        />
        {pairing.verified && <Check aria-hidden className={VERIFIED} />}
      </div>
      {feedback}
    </div>
  );
}

function Name({ draft, edit, disabled }: Pick<Props, 'draft' | 'edit'> & { disabled?: boolean }) {
  const project = draft.access === 'project';
  return (
    <div className="grid min-w-0 gap-2">
      <Label htmlFor="worker-setup-name">{project ? 'Name' : 'Name (optional)'}</Label>
      <Input
        id="worker-setup-name"
        data-testid="worker-setup-name"
        disabled={disabled}
        value={draft.name}
        maxLength={64}
        onChange={(event) => edit({ name: event.target.value })}
        placeholder={(!project && defaultName(draft)) || 'Studio'}
      />
    </div>
  );
}

/** What pairing by address needs. Only the person who pairs can use the worker. */
function ByAddress({ draft, edit, pairing }: Pick<Props, 'draft' | 'edit'> & { pairing: Pairing }) {
  return (
    <>
      {pairing.verified && (
        <div className="grid gap-2">
          <div className="flex flex-wrap items-start gap-4">
            <PairingCode {...pairing} />
            <div className="min-w-36 flex-1">
              <Name draft={draft} edit={edit} disabled={pairing.busy} />
            </div>
          </div>
          {pairing.error ? (
            <FieldMessage error={pairing.error} />
          ) : (
            <p className="text-meta text-muted-foreground">
              On the server:{' '}
              <strong className="font-semibold text-foreground">Connections → Generate pairing code</strong>. Valid for
              5 minutes.
            </p>
          )}
        </div>
      )}
    </>
  );
}

function ToSetUp({ draft, edit, owned, ssh, lost }: Omit<Props, 'next'>) {
  const project = draft.access === 'project';
  const asks = !!owned || draft.access !== 'personal';
  return (
    <>
      <div className={asks ? 'grid items-start gap-4 sm:grid-cols-2' : 'grid'}>
        <Name draft={draft} edit={edit} />
        {asks && <WhoCanUse draft={draft} edit={edit} owned={owned} />}
      </div>
      {lost && <FieldMessage error="Your access to that project changed or couldn’t be confirmed. Choose again." />}
      {project && ssh && <ServerKind draft={draft} edit={edit} />}
      {project && draft.via === 'prepared' ? (
        <MemberAccess draft={draft} edit={edit} />
      ) : (
        ssh && <ProviderChoices draft={draft} edit={edit} />
      )}
    </>
  );
}

export function ServerPage(props: Props) {
  const { draft, edit, ssh, next } = props;
  const pairing = useInlinePairing(draft.target.trim(), draft.name);
  const project = draft.access === 'project';
  const prepared = project && draft.via === 'prepared';
  const byAddress = draft.access === 'personal' && (isAddress(draft) || !ssh);
  const paired = byAddress && (isAddress(draft) || pairing.verified);
  const setUp = {
    label: prepared ? 'Add worker' : 'Set up worker',
    disabled: !serverReady(draft) || (!prepared && !hasProvider(draft)),
    run: next,
  };
  return (
    <WizardPage
      title="Add worker"
      description="A worker is a computer your sessions can run on."
      aside={byAddress && 'Only pair with a server you trust.'}
      next={byAddress ? pairing.next : setUp}
    >
      {prepared ? <PublicId draft={draft} edit={edit} /> : <Server {...{ draft, edit, ssh, pairing }} />}
      {byAddress && <ByAddress draft={draft} edit={edit} pairing={pairing} />}
      {!paired && <ToSetUp {...props} />}
    </WizardPage>
  );
}
