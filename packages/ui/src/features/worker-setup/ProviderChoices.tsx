import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { PROVIDER_NAMES, PROVIDERS } from '../daemon/worker-providers';
import { hasProvider, type EditDraft, type SetupDraft } from './draft';

export function ProviderChoices({ draft, edit }: { draft: SetupDraft; edit: EditDraft }) {
  return (
    <div className="grid gap-2">
      <div
        role="group"
        aria-labelledby="worker-setup-install"
        aria-describedby="worker-setup-install-hint"
        className="flex flex-wrap items-center gap-x-5 gap-y-2"
      >
        <span id="worker-setup-install" className="text-sm font-medium">
          Install on it
        </span>
        {PROVIDERS.map((p) => (
          <Label key={p} htmlFor={`worker-setup-${p}`} className="flex items-center gap-2">
            <Checkbox
              id={`worker-setup-${p}`}
              checked={draft.providers[p]}
              onCheckedChange={(checked) => edit({ providers: { ...draft.providers, [p]: checked === true } })}
              data-testid={`worker-setup-provider-${p}`}
            />
            {PROVIDER_NAMES[p]}
          </Label>
        ))}
      </div>
      <p id="worker-setup-install-hint" className="text-meta text-muted-foreground">
        {hasProvider(draft) ? 'You sign in with your own account during setup.' : 'Choose at least one provider.'}
      </p>
    </div>
  );
}
