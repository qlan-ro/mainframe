import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { PROVIDER_NAMES, PROVIDERS } from '../daemon/worker-providers';
import type { EditDraft, SetupDraft } from './draft';
import { WizardPage } from './WizardPage';

interface Props {
  draft: SetupDraft;
  edit: EditDraft;
  back: () => void;
  next: () => void;
}

export function ProvidersPage({ draft, edit, back, next }: Props) {
  const none = !PROVIDERS.some((p) => draft.providers[p]);
  return (
    <WizardPage
      title="Choose AI providers"
      description="Mainframe installs each one on the server. You sign in with your own account near the end."
      back={back}
      next={{ label: 'Set up worker', disabled: none, run: next }}
    >
      <ProviderChoices draft={draft} edit={edit} />
    </WizardPage>
  );
}

export function ProviderChoices({ draft, edit }: Pick<Props, 'draft' | 'edit'>) {
  const none = !PROVIDERS.some((p) => draft.providers[p]);
  return (
    <div role="group" aria-label="AI providers" className="grid gap-3">
      {PROVIDERS.map((p) => (
        <Label key={p} htmlFor={`worker-setup-${p}`} className="flex items-center gap-2.5">
          <Checkbox
            id={`worker-setup-${p}`}
            checked={draft.providers[p]}
            onCheckedChange={(checked) => edit({ providers: { ...draft.providers, [p]: checked === true } })}
            data-testid={`worker-setup-provider-${p}`}
          />
          {PROVIDER_NAMES[p]}
        </Label>
      ))}
      {none && <p className="text-meta text-muted-foreground">Choose at least one provider.</p>}
    </div>
  );
}
