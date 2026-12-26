import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useClear, useNamedTunnelForm, type NamedTunnelSectionProps } from './use-named-tunnel';

type Form = ReturnType<typeof useNamedTunnelForm>;

function Fields({ form }: { form: Form }) {
  const edit = (set: (value: string) => void) => (event: React.ChangeEvent<HTMLInputElement>) => {
    form.setSaveError(null);
    set(event.target.value);
  };
  return (
    <>
      <div className="grid gap-2">
        <Label htmlFor="named-tunnel-token">Connector token</Label>
        <Input
          id="named-tunnel-token"
          data-testid="named-tunnel-token-input"
          type="password"
          help="Paste the connector token from Cloudflare."
          value={form.token}
          onChange={edit(form.setToken)}
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="named-tunnel-url">Address</Label>
        <Input
          id="named-tunnel-url"
          data-testid="named-tunnel-url-input"
          type="text"
          value={form.url}
          onChange={edit(form.setUrl)}
          placeholder="https://mainframe.example.com"
          help="Use the https:// address you set up at Cloudflare."
        />
      </div>
    </>
  );
}

function missing({ token, url }: Form) {
  if (!token.trim()) return 'Paste the token first';
  return url.trim() ? undefined : 'Enter the address first';
}

/** The form for an address from Cloudflare, and the way back to a temporary one. */
export function OwnAddressDialog({ form, ...props }: NamedTunnelSectionProps & { form: Form }) {
  const { tunnel, hasConfig, savedUrl } = props;
  const clear = useClear(props, form);
  const onOpenChange = (open: boolean) => {
    if (open && savedUrl) form.setUrl(savedUrl);
    form.setSaveError(null);
    form.setOpen(open);
  };
  return (
    <Dialog open={form.open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline" data-testid={hasConfig ? 'named-tunnel-change' : 'named-tunnel-open'}>
          {hasConfig ? 'Change…' : 'Use your own…'}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{hasConfig ? 'Change your address' : 'Use your own address'}</DialogTitle>
          <DialogDescription>
            {hasConfig
              ? 'Your devices have to pair again at the new one.'
              : 'It stays the same, so your devices keep working.'}
          </DialogDescription>
        </DialogHeader>
        <Fields form={form} />
        <DialogFooter>
          {hasConfig && (
            <Button
              variant="ghost"
              className="mr-auto text-muted-foreground"
              data-testid="named-tunnel-clear-config"
              busy={tunnel.togglingAction === 'stop'}
              onClick={(event) => void clear(event.currentTarget)}
            >
              Use a temporary address…
            </Button>
          )}
          <Button
            error={form.saveError ?? undefined}
            data-testid="named-tunnel-save"
            onClick={form.handleSaveAndStart}
            busy={tunnel.togglingAction === 'start'}
            disabledReason={missing(form)}
          >
            Save and start
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
