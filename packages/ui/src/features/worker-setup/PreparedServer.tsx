import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup } from '@/components/ui/radio-group';
import { useOpenExternal } from '../chat/links/use-open-link';
import type { EditDraft, SetupDraft } from './draft';
import { RadioOption } from './RadioOption';

type Fields = { draft: SetupDraft; edit: EditDraft };

const PREPARE_A_SERVER = 'https://github.com/qlan-ro/mainframe/blob/main/docs/projects/WORKERS.md';

export function PublicId({ draft, edit }: Fields) {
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

export function MemberAccess({ draft, edit }: Fields) {
  return (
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
  );
}

/** How a project's worker gets on its server. */
export function ServerKind({ draft, edit }: Fields) {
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
